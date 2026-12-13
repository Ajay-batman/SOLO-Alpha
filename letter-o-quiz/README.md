# Letter A Picture Quiz

A kid-friendly, static preschool picture quiz built with vanilla HTML, CSS, and JavaScript. Players look at two pictures and tap the one that starts with the letter **A**.

No server, build tools, or dependencies are required—open `index.html` in a browser or host it directly on GitHub Pages.

## Features

- **Shuffled Choices**: Left/right placement is randomized on every round, and the next question's images are preloaded for smooth transitions.
- **Interactive Mascot & Progress**: Includes a star progress bar, an animated SVG mascot that reacts to answers, and a trophy completion screen with a **Play again** button.
- **Celebration Effects**: Correct answers and quiz completion trigger confetti, floating balloons, falling treats, coloured papers, and a cheer banner.
- **Built-in Sound & Voice**: Uses the Web Audio API for sound effects and the Web Speech API (`speechSynthesis`) for spoken cheers, with a mute toggle saved in `localStorage`.

## Project Structure

```text
.
├── index.html      # Page layout, mascot SVG, and finish screen
├── style.css       # Styling, responsive layout, and animations
├── script.js       # Game logic, audio/speech, and celebration effects
├── questions.js    # Question list (correct & other image paths)
└── assets/         # Question image pairs (q1–q6)
```

## Run Locally

1. Clone the repository:
   ```bash
   git clone https://github.com/Ajay-batman/Preschool_quiz.git
   ```
2. Open `index.html` in any modern web browser.

## Customizing Questions & Pictures

All questions are defined in `questions.js` inside the `QUESTIONS` array:

```js
const QUESTIONS = [
  { correct: "assets/q1_right.jpg", other: "assets/q1_left.jpg" },
  // ...
];
```

- **Replace existing images**: Swap the files in `assets/` using the same filenames (`*_right.jpg` for the picture starting with **A**, `*_left.jpg` for the other picture).
- **Add or remove questions**: Add, remove, or update entries in `QUESTIONS` in `questions.js`. The game automatically adjusts the total number of stars and shuffles left/right placement.

## Deploy on GitHub Pages

1. Push this project to a GitHub repository.
2. Open **Settings → Pages** in your repository.
3. Under **Build and deployment**, set **Source** to **Deploy from a branch**, select the `main` branch and `/ (root)` folder, then click **Save**.
4. Your site will be live at `https://<your-username>.github.io/<repo-name>/`.
