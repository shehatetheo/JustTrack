import { useRouter } from 'expo-router';
import React, { useMemo } from 'react';
import { Linking, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SheetFrame } from '@/components/layout/SheetFrame';
import { SheetHeader } from '@/components/layout/SheetHeader';
import { InkReveal, PressScale } from '@/components/motion';
import { AppIcon } from '@/components/ui/AppIcon';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Glass } from '@/components/ui/Glass';
import { Spinner } from '@/components/ui/Spinner';
import { ThemedText } from '@/components/ui/ThemedText';
import { HAIRLINE, Radii, Spacing } from '@/constants/theme';
import { useAppTheme } from '@/contexts/ThemeContext';
import { useCurrentTime } from '@/hooks/useCurrentTime';
import { useFastConflict } from '@/hooks/useFast';
import { useLog } from '@/hooks/useLog';
import { useNearby } from '@/hooks/useNearby';
import { useSettings } from '@/hooks/useSettings';
import { chainNames, chainRows } from '@/lib/food/chainDatabase';
import { shortChainName } from '@/lib/food/chainLogos';
import { displayItemName } from '@/lib/food/itemName';
import { cuisineLabel, cuisineTip, formatDistance, sortNearby, type NearbyChain } from '@/lib/nearby/places';
import { bestAcross, LIGHT_KCAL, proteinPicks, type MenuPick } from '@/lib/nearby/protein';
import { remainingFor } from '@/lib/suggest/fill';
import { formatNumber } from '@/utils/format';
import { defaultMealType } from '@/utils/mealTime';

const MAX_RESTAURANTS = 10;

/** High-protein orders at the restaurants around the user, chosen for what is left of their day. */
export default function NearbyScreen() {
  return (
    <SheetFrame>
      <Nearby />
    </SheetFrame>
  );
}

/** What a menu's rows look like once the fast has had its say. */
function useMenus(nearby: readonly NearbyChain[], mealType: ReturnType<typeof defaultMealType>) {
  const conflict = useFastConflict();
  return useMemo(() => nearby.map((item) => ({ ...item, rows: chainRows(item.chain).filter((row) => !conflict(row[2], row[1], mealType)) })), [nearby, conflict, mealType]);
}

function Nearby() {
  const router = useRouter();
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const { now, today } = useCurrentTime();
  const settings = useSettings();
  const { totals } = useLog(today);
  const { state, find, retry } = useNearby();

  const remaining = useMemo(() => remainingFor(settings.calorieGoal, settings.macroGoals, totals), [settings.calorieGoal, settings.macroGoals, totals]);
  const imperial = settings.heightUnit === 'ft_in';
  const mealType = defaultMealType(now);

  const sorted = useMemo(() => (state.status === 'ready' ? sortNearby(state.places, state.here, chainNames()) : null), [state]);
  // In a city there can be dozens; the closest handful is what "near me" means.
  const closest = useMemo(() => (sorted?.chains ?? []).slice(0, MAX_RESTAURANTS), [sorted]);
  const menus = useMenus(closest, mealType);
  const best = useMemo(() => bestAcross(menus.map((menu) => menu.rows), remaining, 3), [menus, remaining]);
  const sections = useMemo(() => menus.map((menu) => ({ ...menu, picks: proteinPicks(menu.rows, remaining, 3) })).filter((menu) => menu.picks.length > 0), [menus, remaining]);
  const distanceOf = useMemo(() => new Map(menus.map((menu) => [menu.chain, menu.meters])), [menus]);

  const open = (pick: MenuPick) => router.push({ pathname: '/food/[id]', params: { id: `chain:${pick.id}`, mealType } });
  const close = () => router.back();
  const light = remaining.calories < LIGHT_KCAL;
  const toGo = remaining.protein > 0 ? `${formatNumber(remaining.protein)} g protein and ${formatNumber(remaining.calories)} kcal to go today` : `Protein is covered for today; ${formatNumber(remaining.calories)} kcal to go`;

  const row = (pick: MenuPick, position: { first: boolean; last: boolean }, withPlace: boolean) => {
    const meters = distanceOf.get(pick.chain);
    const name = displayItemName(pick.chain, pick.name);
    const after = Math.max(0, Math.round(remaining.protein - pick.nutrition.protein));
    const effect = pick.covers === null ? `${Math.round(pick.proteinShare * 100)}% of it is protein` : after === 0 ? 'covers the protein you have left' : `leaves ${formatNumber(after)} g protein to go`;
    return (
      <PressScale
        key={pick.id}
        onPress={() => open(pick)}
        pressScale={0.985}
        haptic="tap"
        accessibilityRole="button"
        accessibilityLabel={`${name}${withPlace ? `, ${shortChainName(pick.chain)}` : ''}, ${formatNumber(pick.nutrition.protein)} grams protein, ${formatNumber(pick.nutrition.calories)} calories, ${effect}`}
        accessibilityHint="Opens it so you can add it to your log"
        style={[styles.row, { backgroundColor: colors.surface, borderColor: colors.border, borderTopWidth: position.first ? HAIRLINE : 0 }, position.first && styles.top, position.last && styles.bottom]}
      >
        <View style={styles.text}>
          <ThemedText variant="body" numberOfLines={2}>
            {name}
          </ThemedText>
          {withPlace ? (
            <ThemedText variant="footnote" color="secondary" numberOfLines={1}>
              {shortChainName(pick.chain)}
              {meters !== undefined ? ` · ${formatDistance(meters, imperial)}` : ''}
            </ThemedText>
          ) : null}
          <ThemedText variant="caption1" color="tertiary" numberOfLines={1}>
            {formatNumber(pick.nutrition.calories)} kcal · C {formatNumber(pick.nutrition.carbs)} · F {formatNumber(pick.nutrition.fat)} g
          </ThemedText>
          <ThemedText variant="caption1" numberOfLines={1} style={{ color: colors.accentText }}>
            {effect}
          </ThemedText>
        </View>
        <View style={styles.protein}>
          <ThemedText variant="figureSmall" style={[styles.tabular, { color: colors.accentText }]}>
            {formatNumber(pick.nutrition.protein)}
          </ThemedText>
          <ThemedText variant="caption2" color="secondary">
            g protein
          </ThemedText>
        </View>
      </PressScale>
    );
  };

  let body: React.ReactNode;
  if (state.status === 'idle') {
    body = (
      <View style={styles.center}>
        <Glass radius={Radii.xl} lit style={styles.ask}>
          <View style={styles.centered}>
            <AppIcon name="pin" size={26} color={colors.accent} />
          </View>
          <ThemedText variant="title3" style={styles.centered}>
            the strongest protein orders around you
          </ThemedText>
          <ThemedText variant="subhead" color="secondary" style={styles.centered}>
            JustTrack looks for restaurants near you and picks the orders that do the most for the protein and calories you have left.
          </ThemedText>
          <Button label="Use my location" onPress={() => void find()} />
          <ThemedText variant="caption1" color="tertiary" style={styles.centered}>
            Only a rough position (rounded to about a kilometre) is sent, to look up places on OpenStreetMap. It is not saved.
          </ThemedText>
        </Glass>
      </View>
    );
  } else if (state.status === 'locating' || state.status === 'searching') {
    body = (
      <View style={styles.center} accessibilityLiveRegion="polite">
        <Spinner size={22} color={colors.accent} />
        <ThemedText variant="tagline" color="secondary">
          {state.status === 'locating' ? 'finding where you are…' : 'looking at what is around…'}
        </ThemedText>
      </View>
    );
  } else if (state.status === 'denied') {
    body = (
      <EmptyState
        title="no map"
        message={state.canAsk ? 'Location was not allowed, so there is no way to tell what is near you.' : 'Location is turned off for JustTrack. You can allow it in Settings, and nothing else in the app needs it.'}
        actionLabel={state.canAsk ? 'Ask again' : 'Open Settings'}
        onAction={() => (state.canAsk ? void find() : void Linking.openSettings().catch(() => {}))}
      />
    );
  } else if (state.status === 'no-position') {
    body = <EmptyState title="lost" message="Your device could not say where it is. Check that location is on, then try again." actionLabel="Try again" onAction={() => void retry()} />;
  } else if (state.status === 'failed') {
    body = <EmptyState title="no answer" message="The restaurant lookup did not answer. Check your connection and try again." actionLabel="Try again" onAction={() => void retry()} />;
  } else {
    const others = sorted?.others ?? [];
    body = (
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + Spacing['3xl'] }]}>
        <ThemedText variant="footnote" color="secondary">
          {toGo}
          {settings.macroGoals ? '' : ', on a balanced split'}.
        </ThemedText>
        {light ? <Banner tone="info" icon="info" message="The day is nearly full, so these are the lightest strong orders rather than full meals." /> : null}

        {sections.length === 0 ? (
          <Glass radius={Radii.xl} style={styles.none}>
            <ThemedText variant="title3">nothing with a menu here</ThemedText>
            <ThemedText variant="subhead" color="secondary">
              {others.length > 0 ? 'None of the restaurants in JustTrack are close by. Some pointers for what is around are below.' : 'No restaurants turned up near you on the map.'}
            </ThemedText>
          </Glass>
        ) : (
          <InkReveal style={styles.sections}>
            {best.length > 1 ? (
              <View>
                <ThemedText variant="overline" color="tertiary" style={styles.label}>
                  BEST ORDERS NEAR YOU
                </ThemedText>
                {best.map((pick, index) => row(pick, { first: index === 0, last: index === best.length - 1 }, true))}
              </View>
            ) : null}
            {sections.map((section) => (
              <View key={section.chain}>
                <View style={styles.sectionHead}>
                  <ThemedText variant="overline" color="tertiary" style={styles.text}>
                    {shortChainName(section.chain).toUpperCase()}
                  </ThemedText>
                  <ThemedText variant="caption1" color="secondary">
                    {formatDistance(section.meters, imperial)}
                    {section.count > 1 ? ` · ${section.count} nearby` : ''}
                  </ThemedText>
                </View>
                {section.picks.map((pick, index) => row(pick, { first: index === 0, last: index === section.picks.length - 1 }, false))}
              </View>
            ))}
          </InkReveal>
        )}

        {others.length > 0 ? (
          <View>
            <ThemedText variant="overline" color="tertiary" style={styles.label}>
              ALSO NEARBY
            </ThemedText>
            <ThemedText variant="caption1" color="tertiary" style={styles.label}>
              JustTrack has no menu for these, so these are general pointers, not numbers.
            </ThemedText>
            {others.map(({ place, meters }, index) => (
              <View
                key={place.id}
                style={[styles.row, { backgroundColor: colors.surface, borderColor: colors.border, borderTopWidth: index === 0 ? HAIRLINE : 0 }, index === 0 && styles.top, index === others.length - 1 && styles.bottom]}
                accessible
                accessibilityLabel={`${place.name}, ${formatDistance(meters, imperial)}. ${cuisineTip(place.cuisine)}`}
              >
                <View style={styles.text}>
                  <ThemedText variant="body" numberOfLines={1}>
                    {place.name}
                  </ThemedText>
                  <ThemedText variant="footnote" color="secondary" numberOfLines={1}>
                    {[cuisineLabel(place.cuisine), formatDistance(meters, imperial)].filter(Boolean).join(' · ')}
                  </ThemedText>
                  <ThemedText variant="caption1" color="tertiary">
                    {cuisineTip(place.cuisine)}
                  </ThemedText>
                </View>
              </View>
            ))}
          </View>
        ) : null}

        <ThemedText variant="caption1" color="tertiary" style={styles.credit}>
          Places © OpenStreetMap contributors. Menu numbers are each restaurant’s own published nutrition. JustTrack is not affiliated with or endorsed by any of them. Ideas only; eat what suits you.
        </ThemedText>
        <Button label="Look again" variant="quiet" size="md" onPress={() => void find()} />
      </ScrollView>
    );
  }

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <SheetHeader title="protein near you" tagline="the strongest orders around" onClose={close} />
      {body}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingHorizontal: Spacing.lg, paddingTop: Spacing.md, gap: Spacing.lg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: Spacing.md, padding: Spacing.lg },
  ask: { padding: Spacing.xl, gap: Spacing.md, alignItems: 'stretch', alignSelf: 'stretch' },
  centered: { textAlign: 'center', alignSelf: 'center' },
  none: { padding: Spacing.lg, gap: Spacing.sm },
  sections: { gap: Spacing.lg },
  label: { marginBottom: Spacing.sm },
  sectionHead: { flexDirection: 'row', alignItems: 'baseline', gap: Spacing.md, marginBottom: Spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingVertical: Spacing.md, paddingHorizontal: Spacing.lg, minHeight: 60, borderLeftWidth: HAIRLINE, borderRightWidth: HAIRLINE, borderBottomWidth: HAIRLINE },
  top: { borderTopLeftRadius: Radii.xl, borderTopRightRadius: Radii.xl },
  bottom: { borderBottomLeftRadius: Radii.xl, borderBottomRightRadius: Radii.xl },
  text: { flex: 1, gap: 2 },
  protein: { alignItems: 'flex-end' },
  tabular: { fontVariant: ['tabular-nums'] },
  credit: { textAlign: 'center' },
});
