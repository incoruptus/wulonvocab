import type { Entry } from "../types";
import { firstDefinition, firstTranslation } from "./quiz";
import type { PersonalQuizQuestion } from "./quizBank";

/** 义项快照用于阻止同词头不同义项被静默复用；旧题没有快照时仍由原校验器裁决。 */
export function quizSenseMatches(question: PersonalQuizQuestion, entry: Entry): boolean {
  const translationSense = firstTranslation(entry);
  const definitionSense = firstDefinition(entry);
  const normalize = (value: string) => value.trim().toLowerCase().replace(/\s+/g, " ");
  const pos = translationSense?.pos || definitionSense?.pos || "";
  if (question.pos.trim() && pos && normalize(question.pos) !== normalize(pos)) return false;
  if (question.translation && translationSense?.text && normalize(question.translation) !== normalize(translationSense.text)) return false;
  if (question.definition && definitionSense?.text && normalize(question.definition) !== normalize(definitionSense.text)) return false;
  return true;
}
