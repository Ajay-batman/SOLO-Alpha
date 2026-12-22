import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  where
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";
import { db } from "./firebase.js";

/**
 * Resolve a repo-relative asset path (e.g. "assets/letters/a/q1_right.jpg")
 * so it loads cleanly from both root pages and one-level-deep subfolders.
 */
export function resolveLessonAssetUrl(rawPath, prefix = "../") {
  const val = String(rawPath || "").trim();
  if (!val) return "";
  if (/^(https?:\/\/|data:|blob:|\/|\.\.\/)/i.test(val)) return val;
  return `${prefix}${val.replace(/^\.\//, "")}`;
}

/**
 * Normalize a Firestore `Lesson` document into `{ lesson, letter_name, prompt, questions }`,
 * where each question has `{ question_no, correct, other, img1, img2, Answer }`.
 */
export function normalizeLessonDoc(docData, assetPrefix = "../") {
  if (!docData || !Array.isArray(docData.letters)) return null;

  const questions = [...docData.letters]
    .sort((a, b) => (Number(a?.question_no) || 0) - (Number(b?.question_no) || 0))
    .map((q) => {
      const img1 = resolveLessonAssetUrl(q?.img1, assetPrefix);
      const img2 = resolveLessonAssetUrl(q?.img2, assetPrefix);
      const answerKey = String(q?.Answer || "img1").trim().toLowerCase();
      const isImg2Answer = answerKey === "img2" || answerKey === "left";
      return {
        question_no: Number(q?.question_no) || 0,
        img1,
        img2,
        Answer: q?.Answer || "img1",
        correct: isImg2Answer ? img2 : img1,
        other: isImg2Answer ? img1 : img2
      };
    });

  return {
    lesson: String(docData.lesson || "Alphabets").trim(),
    letter_name: String(docData.letter_name || "").trim().toUpperCase(),
    prompt: String(docData.prompt || "").trim(),
    questions
  };
}

/**
 * Fetch a `Lesson` document from Firestore (tries `Lesson/{lesson}_{LETTER}` first,
 * then falls back to querying `lesson` + `letter_name`).
 */
export async function fetchLessonQuestions({
  lesson = "Alphabets",
  letter_name,
  assetPrefix = "../"
} = {}) {
  const cleanLesson = String(lesson || "Alphabets").trim();
  const cleanLetter = String(letter_name || "").trim().toUpperCase();
  if (!cleanLetter) throw new Error("letter_name is required.");

  const directRef = doc(db, "Lesson", `${cleanLesson}_${cleanLetter}`);
  const directSnap = await getDoc(directRef);
  if (directSnap.exists()) {
    return normalizeLessonDoc(directSnap.data(), assetPrefix);
  }

  const q = query(
    collection(db, "Lesson"),
    where("lesson", "==", cleanLesson),
    where("letter_name", "==", cleanLetter),
    limit(1)
  );
  const querySnap = await getDocs(q);
  if (querySnap.empty) return null;

  return normalizeLessonDoc(querySnap.docs[0].data(), assetPrefix);
}
