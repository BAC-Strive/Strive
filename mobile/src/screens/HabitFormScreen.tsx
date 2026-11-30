import { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { RootStackParamList } from "../navigation/RootNavigator";
import { Ionicons } from "@expo/vector-icons";
import { createHabit, deleteHabit, updateHabit } from "../api/habits";
import DeleteHabitDialog from "../components/DeleteHabitDialog";
import { ApiError } from "../api/client";
import type { Difficulty, Goal, GoalMode } from "../types/habit";
import { COLORS } from "../theme/colors";

type Props = NativeStackScreenProps<RootStackParamList, "HabitForm">;

// Mandag først som i skitsen. value følger Date.getDay(): 0 = søndag … 6 = lørdag
const WEEKDAYS = [
  { value: 1, short: "M", name: "Mandag" },
  { value: 2, short: "T", name: "Tirsdag" },
  { value: 3, short: "O", name: "Onsdag" },
  { value: 4, short: "T", name: "Torsdag" },
  { value: 5, short: "F", name: "Fredag" },
  { value: 6, short: "L", name: "Lørdag" },
  { value: 0, short: "S", name: "Søndag" },
];

const DIFFICULTIES: { value: Difficulty; label: string }[] = [
  { value: "let", label: "Let" },
  { value: "middel", label: "Middel" },
  { value: "svær", label: "Svær" },
];

// null = intet mål, altså en almindelig "gjort"-vane
const GOAL_MODES: { value: GoalMode | null; label: string }[] = [
  { value: null, label: "Intet" },
  { value: "amount", label: "Mængde" },
  { value: "steps", label: "Trin" },
];

// Læser et tal skrevet på dansk: "0,5" er et halvt, og "8.000" er otte tusind. NaN, hvis det ikke er et tal.
function parseNumber(text: string): number {
  const value = text.replace(/\s/g, "");
  if (value === "") return NaN;
  if (value.includes(",")) return Number(value.replace(/\./g, "").replace(",", "."));
  if (/^\d{1,3}(\.\d{3})+$/.test(value)) return Number(value.replace(/\./g, ""));
  return Number(value);
}

// Viser et tal på dansk, fx 0.5 som "0,5"
function formatNumber(value: number): string {
  return String(value).replace(".", ",");
}

// Samme regler som backend, så brugeren får besked med det samme uden at vente på serveren.
// Backend validerer stadig, da man kan kalde API'et uden om appen.
function validate(
  name: string,
  weekdays: number[],
  goalMode: GoalMode | null,
  target: string,
  unit: string,
): string | null {
  if (name.trim() === "") return "Navn skal udfyldes";
  if (weekdays.length === 0) return "Vælg mindst én dag";

  if (goalMode) {
    const value = parseNumber(target);
    if (goalMode === "amount") {
      if (!(value > 0) || value > 100000) return "Målet skal være et tal over 0";
      if (unit.trim() === "") return "Enhed skal udfyldes, fx liter";
    }
    if (goalMode === "steps" && !(Number.isInteger(value) && value >= 1 && value <= 20)) {
      return "Antal trin skal være et helt tal fra 1 til 20";
    }
  }
  return null;
}

export default function HabitFormScreen({ navigation, route }: Props) {
  // Er der en vane med, redigerer vi den (US7). Ellers oprettes en ny (US6).
  const habit = route.params?.habit;

  const [name, setName] = useState(habit?.name ?? "");
  const [weekdays, setWeekdays] = useState<number[]>(habit?.weekdays ?? []);
  const [difficulty, setDifficulty] = useState<Difficulty>(habit?.difficulty ?? "middel");
  // Målet gemmes som tekst, mens man skriver, og laves først om til et tal, når man gemmer
  const [goalMode, setGoalMode] = useState<GoalMode | null>(habit?.goal?.mode ?? null);
  const [target, setTarget] = useState(habit?.goal ? formatNumber(habit.goal.target) : "");
  const [unit, setUnit] = useState(habit?.goal?.unit ?? "");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Sletning (US9) ligger på redigeringsskærmen, så man ikke sletter en vane ved et fejltryk i oversigten
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Tilføjer dagen, hvis den ikke er valgt, ellers fjernes den
  function toggleDay(day: number) {
    setWeekdays((current) =>
      current.includes(day) ? current.filter((d) => d !== day) : [...current, day],
    );
  }

  async function handleSubmit() {
    const validationError = validate(name, weekdays, goalMode, target, unit);
    if (validationError) {
      setError(validationError);
      return;
    }

    const goal: Goal | null = goalMode
      ? { mode: goalMode, target: parseNumber(target), unit: unit.trim() || undefined }
      : null;

    setError(null);
    setIsSubmitting(true);
    try {
      const values = { name: name.trim(), weekdays, difficulty };
      if (habit) {
        // goal: null fjerner et eksisterende mål
        await updateHabit(habit._id, { ...values, goal });
      } else {
        await createHabit({ ...values, goal: goal ?? undefined });
      }
      // Tilbage til oversigten, som selv henter vanerne igen via useFocusEffect
      navigation.goBack();
    } catch (err) {
      // ApiError indeholder backends besked, fx "Navn må højst være 50 tegn"
      setError(err instanceof ApiError ? err.message : "Noget gik galt. Prøv igen.");
      setIsSubmitting(false);
    }
  }

  function closeDeleteDialog() {
    setShowDeleteDialog(false);
    setDeleteError(null);
  }

  async function handleDelete() {
    if (!habit) return;

    setIsDeleting(true);
    setDeleteError(null);
    try {
      await deleteHabit(habit._id);
      // Oversigten henter vanerne igen via useFocusEffect, så den slettede vane er væk
      navigation.goBack();
    } catch (err) {
      // 404: vanen er allerede slettet (fx på en anden telefon), så målet er nået
      if (err instanceof ApiError && err.status === 404) {
        navigation.goBack();
        return;
      }
      setDeleteError(err instanceof ApiError ? err.message : "Kunne ikke slette vanen");
      setIsDeleting(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.field}>
          <Text style={styles.label}>Navn</Text>
          <TextInput
            style={styles.input}
            value={name}
            onChangeText={setName}
            placeholder="Fx Træn 30 minutter"
            placeholderTextColor={COLORS.muted}
            maxLength={50}
            returnKeyType="done" // Lukker kun tastaturet, så brugeren også vælger dage og sværhedsgrad
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>Ugedage</Text>
          <View style={styles.row}>
            {WEEKDAYS.map((day) => {
              const selected = weekdays.includes(day.value);
              return (
                <Pressable
                  key={day.value}
                  onPress={() => toggleDay(day.value)}
                  style={[styles.day, selected && styles.selected]}
                  accessibilityRole="checkbox"
                  accessibilityLabel={day.name}
                  accessibilityState={{ checked: selected }}
                >
                  <Text style={[styles.dayText, selected && styles.selectedText]}>{day.short}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>Sværhedsgrad</Text>
          <View style={styles.row}>
            {DIFFICULTIES.map((option) => {
              const selected = difficulty === option.value;
              return (
                <Pressable
                  key={option.value}
                  onPress={() => setDifficulty(option.value)}
                  style={[styles.difficulty, selected && styles.difficultySelected]}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                >
                  <Text style={[styles.difficultyText, selected && styles.difficultySelectedText]}>
                    {option.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>Mål for dagen</Text>
          <View style={styles.row}>
            {GOAL_MODES.map((option) => {
              const selected = goalMode === option.value;
              return (
                <Pressable
                  key={option.label}
                  onPress={() => setGoalMode(option.value)}
                  style={[styles.difficulty, selected && styles.difficultySelected]}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                >
                  <Text style={[styles.difficultyText, selected && styles.difficultySelectedText]}>
                    {option.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {goalMode ? (
            <>
              <View style={[styles.row, styles.goalInputs]}>
                <TextInput
                  style={[styles.input, styles.goalInput]}
                  value={target}
                  onChangeText={setTarget}
                  placeholder={goalMode === "amount" ? "Mål, fx 2" : "Antal trin, fx 4"}
                  placeholderTextColor={COLORS.muted}
                  // Trin er hele tal, mængde må have komma
                  keyboardType={goalMode === "amount" ? "decimal-pad" : "number-pad"}
                  maxLength={7}
                  accessibilityLabel={goalMode === "amount" ? "Mål" : "Antal trin"}
                />
                <TextInput
                  style={[styles.input, styles.goalInput]}
                  value={unit}
                  onChangeText={setUnit}
                  placeholder={goalMode === "amount" ? "Enhed, fx liter" : "Enhed (valgfri)"}
                  placeholderTextColor={COLORS.muted}
                  maxLength={20}
                  accessibilityLabel="Enhed"
                />
              </View>
              <Text style={styles.hint}>
                {goalMode === "amount"
                  ? "Du skriver selv, hvor meget du har klaret, fx 0,5 liter. Vanen er gennemført, når du når målet."
                  : "Du trykker én gang for hvert trin, fx hver øvelse. Vanen er gennemført ved det sidste trin."}
              </Text>
            </>
          ) : null}
        </View>

        {error ? <Text style={styles.error}>{error}</Text> : null}

        <Pressable
          onPress={handleSubmit}
          disabled={isSubmitting}
          style={({ pressed }) => [styles.button, pressed && styles.pressed]}
          accessibilityRole="button"
        >
          {isSubmitting ? (
            <ActivityIndicator color={COLORS.white} />
          ) : (
            <Text style={styles.buttonText}>{habit ? "Gem ændringer" : "Gem vane"}</Text>
          )}
        </Pressable>

        {habit ? (
          <Pressable
            onPress={() => setShowDeleteDialog(true)}
            disabled={isSubmitting}
            style={({ pressed }) => [styles.deleteButton, pressed && styles.pressed]}
            accessibilityRole="button"
          >
            <Ionicons name="trash-outline" size={20} color={COLORS.error} />
            <Text style={styles.deleteButtonText}>Slet vane</Text>
          </Pressable>
        ) : null}
      </ScrollView>

      <DeleteHabitDialog
        habit={showDeleteDialog && habit ? habit : null}
        isDeleting={isDeleting}
        error={deleteError}
        onCancel={closeDeleteDialog}
        onConfirm={handleDelete}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.background },
  content: { padding: 24 },
  field: { marginBottom: 24 },
  label: { fontSize: 14, color: COLORS.muted, marginBottom: 8 },
  input: {
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 14,
    fontSize: 16,
    color: COLORS.text,
  },
  row: { flexDirection: "row", gap: 8 },
  day: {
    flex: 1,
    height: 48,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
  },
  dayText: { fontSize: 16, color: COLORS.muted },
  selected: { backgroundColor: COLORS.green, borderColor: COLORS.green },
  selectedText: { color: COLORS.white, fontWeight: "600" },
  difficulty: {
    flex: 1,
    paddingVertical: 16,
    alignItems: "center",
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
  },
  difficultySelected: { borderColor: COLORS.green, borderWidth: 1.5 },
  difficultyText: { fontSize: 16, color: COLORS.muted },
  difficultySelectedText: { color: COLORS.greenDark, fontWeight: "600" },
  goalInputs: { marginTop: 12 },
  goalInput: { flex: 1 },
  hint: { fontSize: 13, color: COLORS.muted, marginTop: 8, lineHeight: 18 },
  error: { color: COLORS.error, fontSize: 14, marginBottom: 12 },
  button: {
    backgroundColor: COLORS.green,
    borderRadius: 12,
    paddingVertical: 16,
    alignItems: "center",
  },
  pressed: { opacity: 0.7 },
  buttonText: { color: COLORS.white, fontSize: 17, fontWeight: "600" },
  deleteButton: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 6,
    marginTop: 12,
    paddingVertical: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.error,
  },
  deleteButtonText: { color: COLORS.error, fontSize: 17, fontWeight: "600" },
});
