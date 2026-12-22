import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  setDoc,
  updateDoc,
  where
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";
import { auth, db } from "./firebase.js";

/**
 * Check whether a letter already exists under a lesson in the `lesson` array,
 * and return the next `lesson` array if an insertion is needed.
 */
export function resolveNextLessonProgress(existingLessonList, lessonName, letterName) {
  const cleanLesson = String(lessonName || "").trim();
  const cleanLetter = String(letterName || "").trim();
  if (!cleanLesson) throw new Error("lesson_name is required.");
  if (!cleanLetter) throw new Error("letter_name is required.");

  const list = Array.isArray(existingLessonList)
    ? existingLessonList.map((item) => ({
        lesson_name: String(item?.lesson_name || "").trim(),
        letter: Array.isArray(item?.letter)
          ? item.letter.map((l) => ({
              letter_name: String(l?.letter_name || "").trim(),
              finsihed_task: Number(l?.finsihed_task) || 0
            }))
          : []
      }))
    : [];

  const lessonIdx = list.findIndex(
    (entry) => entry.lesson_name.toLowerCase() === cleanLesson.toLowerCase()
  );

  if (lessonIdx !== -1) {
    const alreadyHasLetter = list[lessonIdx].letter.some(
      (entry) => entry.letter_name.toLowerCase() === cleanLetter.toLowerCase()
    );
    if (alreadyHasLetter) {
      return { alreadyExists: true, lesson: list };
    }
    list[lessonIdx].letter.push({
      letter_name: cleanLetter,
      finsihed_task: 0
    });
    return { alreadyExists: false, lesson: list };
  }

  list.push({
    lesson_name: cleanLesson,
    letter: [
      {
        letter_name: cleanLetter,
        finsihed_task: 0
      }
    ]
  });

  return { alreadyExists: false, lesson: list };
}

/**
 * Fetch the `progress` document for a user via `user_id` query (returns null if none exists).
 */
export async function getUserProgress(uid) {
  if (!uid) throw new Error("User ID is required.");
  const q = query(
    collection(db, "progress"),
    where("user_id", "==", uid),
    limit(1)
  );
  const snap = await getDocs(q);
  if (snap.empty) return null;
  return snap.docs[0].data();
}

/**
 * Handle a user clicking a card inside the lessons page:
 * 1. If no `progress` doc exists for `user_id` -> create `progress/{uid}` with user_id, email_id, name, and lesson array.
 * 2. If `progress` exists and the letter is already recorded -> return `action: "navigate"` without writing.
 * 3. Otherwise -> update `lesson` array with the new lesson/letter entry (`finsihed_task: 0`).
 */
export async function recordLessonCardClick({
  lesson_name,
  letter_name,
  user = auth.currentUser,
  name = "",
  email_id = ""
}) {
  if (!user || !user.uid) {
    throw new Error("You must be signed in to track lesson progress.");
  }

  const uid = user.uid;
  const cleanEmail = String(email_id || user.email || "").trim();
  let cleanName = String(name || user.displayName || "").trim();

  const q = query(
    collection(db, "progress"),
    where("user_id", "==", uid),
    limit(1)
  );
  const querySnap = await getDocs(q);

  if (querySnap.empty) {
    if (!cleanName) {
      try {
        const userSnap = await getDoc(doc(db, "user", uid));
        if (userSnap.exists()) {
          cleanName = String(userSnap.data().user_name || "").trim();
        }
      } catch {
        // Fallback to email prefix if user profile lookup fails
      }
    }
    if (!cleanName) {
      cleanName = cleanEmail ? cleanEmail.split("@")[0] : "Learner";
    }

    const { lesson } = resolveNextLessonProgress([], lesson_name, letter_name);
    const createdDoc = {
      user_id: uid,
      email_id: cleanEmail,
      name: cleanName,
      lesson
    };

    await setDoc(doc(db, "progress", uid), createdDoc);
    return { action: "created", alreadyExists: false, progress: createdDoc };
  }

  const existingSnap = querySnap.docs[0];
  const existingData = existingSnap.data();
  const { alreadyExists, lesson } = resolveNextLessonProgress(
    existingData.lesson,
    lesson_name,
    letter_name
  );

  if (alreadyExists) {
    return { action: "navigate", alreadyExists: true, progress: existingData };
  }

  await updateDoc(existingSnap.ref, {
    user_id: uid,
    lesson
  });

  return {
    action: "updated",
    alreadyExists: false,
    progress: { ...existingData, user_id: uid, lesson }
  };
}

/**
 * Find `lesson_name` + `letter_name` in `existingLessonList` and increment its
 * `finsihed_task` count by 1. Returns `{ matched: false }` if not present.
 */
export function resolveIncrementLetterTask(existingLessonList, lessonName, letterName) {
  const cleanLesson = String(lessonName || "").trim();
  const cleanLetter = String(letterName || "").trim();
  if (!cleanLesson) throw new Error("lesson_name is required.");
  if (!cleanLetter) throw new Error("letter_name is required.");
  if (!Array.isArray(existingLessonList)) return { matched: false, lesson: [] };

  let matched = false;
  let nextCount = 0;

  const nextList = existingLessonList.map((item) => {
    const itemLesson = String(item?.lesson_name || "").trim();
    const letters = Array.isArray(item?.letter)
      ? item.letter.map((l) => ({
          letter_name: String(l?.letter_name || "").trim(),
          finsihed_task: Number(l?.finsihed_task) || 0
        }))
      : [];

    if (itemLesson.toLowerCase() === cleanLesson.toLowerCase()) {
      for (const entry of letters) {
        if (entry.letter_name.toLowerCase() === cleanLetter.toLowerCase()) {
          entry.finsihed_task += 1;
          nextCount = entry.finsihed_task;
          matched = true;
          break;
        }
      }
    }

    return { lesson_name: itemLesson, letter: letters };
  });

  return { matched, finsihed_task: nextCount, lesson: nextList };
}

/**
 * Increment `finsihed_task` by 1 for the matching letter in the logged-in user's
 * `progress` document when the user clicks Next after answering a question.
 */
export async function incrementLetterTask({
  lesson_name = "Alphabets",
  letter_name,
  user
} = {}) {
  let activeUser = user;
  if (!activeUser) {
    if (typeof auth.authStateReady === "function") {
      await auth.authStateReady();
    }
    activeUser = auth.currentUser;
  }
  if (!activeUser || !activeUser.uid) {
    return { updated: false, reason: "not_signed_in" };
  }

  const uid = activeUser.uid;
  const q = query(
    collection(db, "progress"),
    where("user_id", "==", uid),
    limit(1)
  );
  const querySnap = await getDocs(q);
  if (querySnap.empty) {
    return { updated: false, reason: "no_progress_doc" };
  }

  const existingSnap = querySnap.docs[0];
  const existingData = existingSnap.data();
  const { matched, finsihed_task, lesson } = resolveIncrementLetterTask(
    existingData.lesson,
    lesson_name,
    letter_name
  );

  if (!matched) {
    return { updated: false, reason: "letter_not_found" };
  }

  await updateDoc(existingSnap.ref, {
    user_id: uid,
    lesson
  });

  return {
    updated: true,
    finsihed_task,
    progress: { ...existingData, user_id: uid, lesson }
  };
}

/**
 * Read the saved `finsihed_task` count for a given lesson + letter for the
 * signed-in user. Returns 0 if signed out or not recorded yet.
 */
export async function getLetterFinishedTask({
  lesson_name = "Alphabets",
  letter_name,
  user
} = {}) {
  let activeUser = user;
  if (!activeUser) {
    if (typeof auth.authStateReady === "function") {
      await auth.authStateReady();
    }
    activeUser = auth.currentUser;
  }
  if (!activeUser || !activeUser.uid) return 0;

  const progressDoc = await getUserProgress(activeUser.uid);
  if (!progressDoc || !Array.isArray(progressDoc.lesson)) return 0;

  const cleanLesson = String(lesson_name || "").trim().toLowerCase();
  const cleanLetter = String(letter_name || "").trim().toLowerCase();
  const lessonEntry = progressDoc.lesson.find(
    (item) => String(item?.lesson_name || "").trim().toLowerCase() === cleanLesson
  );
  if (!lessonEntry || !Array.isArray(lessonEntry.letter)) return 0;

  const letterEntry = lessonEntry.letter.find(
    (item) => String(item?.letter_name || "").trim().toLowerCase() === cleanLetter
  );
  return Number(letterEntry?.finsihed_task) || 0;
}
