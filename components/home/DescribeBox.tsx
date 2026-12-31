import React, { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { Button } from '@/components/ui/Button';
import { FocusLine } from '@/components/ui/FocusLine';
import { Glass } from '@/components/ui/Glass';
import { ThemedText } from '@/components/ui/ThemedText';
import { Haptic } from '@/constants/motion';
import { Radii, Spacing, Typography } from '@/constants/theme';
import { useAppTheme } from '@/contexts/ThemeContext';
import { useMealScan } from '@/hooks/useMealScan';
import { MAX_DESCRIPTION_LENGTH } from '@/services/mealScanService';

/**
 * The app's main way in, on Home: type what you ate the way you'd say it
 * and it becomes foods with calories and macros to check and log. The same
 * thing the "describe it" sheet does, without opening anything first.
 */
export function DescribeBox() {
  const { colors } = useAppTheme();
  const { describe, busy } = useMealScan();
  const [text, setText] = useState('');
  const [focused, setFocused] = useState(false);
  const trimmed = text.trim();
  const canSubmit = trimmed.length > 0 && !busy;

  const submit = () => {
    if (!canSubmit) return;
    Haptic.log();
    // Home stays underneath, so the review opens on top of it; the box is empty again on the way back.
    void describe(trimmed, { from: 'home' });
    setText('');
  };

  return (
    <Glass radius={Radii['2xl']} lit={focused} style={styles.box}>
      <View style={styles.row}>
        <TextInput
          value={text}
          onChangeText={(value) => setText(value.slice(0, MAX_DESCRIPTION_LENGTH))}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder="What did you eat?"
          placeholderTextColor={colors.textSecondary}
          selectionColor={colors.accent}
          multiline
          returnKeyType="done"
          blurOnSubmit
          onSubmitEditing={submit}
          accessibilityLabel="Describe what you ate"
          accessibilityHint="Type a meal in your own words, then work it out into calories"
          style={[Typography.body, styles.input, { color: colors.text }]}
        />
        <Button label={busy ? 'Working…' : 'Work it out'} size="md" fullWidth={false} onPress={submit} disabled={!canSubmit} haptic={null} accessibilityLabel="Work out the calories" />
      </View>
      <FocusLine active={focused} />
      {focused || trimmed ? (
        <ThemedText variant="caption1" color="secondary">
          Say it your way: “2 eggs, toast with butter, an iced latte”.
        </ThemedText>
      ) : null}
    </Glass>
  );
}

const styles = StyleSheet.create({
  box: { marginTop: Spacing.md, paddingVertical: Spacing.sm, paddingLeft: Spacing.lg, paddingRight: Spacing.sm, gap: Spacing.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  // Grows with what is typed, up to a few lines.
  input: { flex: 1, minHeight: 24, maxHeight: 96, textAlignVertical: 'center', outlineStyle: 'solid', outlineWidth: 0, paddingVertical: Spacing.sm },
});
