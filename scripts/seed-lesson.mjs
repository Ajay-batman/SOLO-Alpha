import crypto from "node:crypto";
import fs from "node:fs";

const keyPath = process.argv[2] || process.env.GOOGLE_APPLICATION_CREDENTIALS;
if (!keyPath || !fs.existsSync(keyPath)) {
  console.error(
    "Usage: node scripts/seed-lesson.mjs <path-to-serviceAccountKey.json>\n" +
      "Or set GOOGLE_APPLICATION_CREDENTIALS to the JSON key path."
  );
  process.exit(1);
}

const serviceAccount = JSON.parse(fs.readFileSync(keyPath, "utf8"));

function base64Url(input) {
  return Buffer.from(input)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

async function getAdminAccessToken() {
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = base64Url(
    JSON.stringify({
      iss: serviceAccount.client_email,
      scope: "https://www.googleapis.com/auth/datastore",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600
    })
  );

  const signingInput = `${header}.${claim}`;
  const signature = crypto
    .createSign("RSA-SHA256")
    .update(signingInput)
    .sign(serviceAccount.private_key);
  const jwt = `${signingInput}.${base64Url(signature)}`;

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwt
    })
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(`OAuth token error: ${JSON.stringify(data)}`);
  }
  return data.access_token;
}

function buildLetterQuestions(letter, count = 6) {
  const lower = letter.toLowerCase();
  return Array.from({ length: count }, (_, idx) => {
    const qNo = idx + 1;
    return {
      mapValue: {
        fields: {
          question_no: { integerValue: String(qNo) },
          img1: { stringValue: `assets/letters/${lower}/q${qNo}_right.jpg` },
          img2: { stringValue: `assets/letters/${lower}/q${qNo}_left.jpg` },
          Answer: { stringValue: "img1" }
        }
      }
    };
  });
}

async function seedLessonDoc(accessToken, { lesson = "Alphabets", letter_name = "A", prompt, count = 6 }) {
  const upper = letter_name.toUpperCase();
  const docId = `${lesson}_${upper}`;
  const url = `https://firestore.googleapis.com/v1/projects/${serviceAccount.project_id}/databases/(default)/documents/Lesson/${docId}`;

  const payload = {
    fields: {
      lesson: { stringValue: lesson },
      letter_name: { stringValue: upper },
      prompt: { stringValue: prompt || `Which picture starts with ${upper}?` },
      letters: {
        arrayValue: {
          values: buildLetterQuestions(upper, count)
        }
      }
    }
  };

  const res = await fetch(url, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(payload)
  });

  const json = await res.json();
  if (!res.ok) {
    throw new Error(`Firestore seed failed for ${docId}: ${JSON.stringify(json)}`);
  }
  console.log(`Seeded Lesson/${docId} (${count} questions)`);
}

const accessToken = await getAdminAccessToken();
await seedLessonDoc(accessToken, {
  lesson: "Alphabets",
  letter_name: "A",
  prompt: "Which picture starts with A?",
  count: 6
});
