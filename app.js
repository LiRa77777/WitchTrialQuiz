const QUESTION_COUNT = 10;
let allComics = [];
let allCharacters = [];
let questions = [];
let currentIndex = 0;
let correctCount = 0;
let answered = false;
let currentMode = "comic";
let activeQuestionCount = QUESTION_COUNT;

const $ = (id) => document.getElementById(id);
const screens = ["home-screen", "quiz-screen", "result-screen"];

function showScreen(id) {
  screens.forEach((screen) => $(screen).classList.toggle("hidden", screen !== id));
}

function shuffle(items) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function getPlayableComics() {
  return allComics.filter((item) => Number.isInteger(item.episode) && item.imageUrl);
}

function getRegisteredCharacters() {
  return allCharacters.filter((character) =>
    character &&
    typeof character.id === "string" && character.id.trim() &&
    typeof character.name === "string" && character.name.trim() &&
    Array.isArray(character.introductions)
  );
}

function getCharacterQuestions() {
  return getRegisteredCharacters().flatMap((character) => {
    // episode が設定された紹介文だけを問題の正解候補にする。
    // episode のないデータはダミー選択肢専用。
    return character.introductions
      .filter((intro) =>
        intro &&
        Number.isInteger(intro.episode) && intro.episode > 0 &&
        typeof intro.description === "string" && intro.description.trim()
      )
      .map((intro) => ({
        episode: intro.episode,
        character,
        description: intro.description.trim(),
        answerId: `${character.id}::${intro.episode}`
      }));
  });
}

function getAllIntroductions() {
  return getCharacterQuestions();
}

async function loadData() {
  try {
    const [comicResponse, characterResponse] = await Promise.all([
      fetch("comics.json", { cache: "no-store" }),
      fetch("characters.json", { cache: "no-store" })
    ]);
    if (!comicResponse.ok) throw new Error(`comics.json: HTTP ${comicResponse.status}`);
    if (!characterResponse.ok) throw new Error(`characters.json: HTTP ${characterResponse.status}`);
    allComics = await comicResponse.json();
    allCharacters = await characterResponse.json();
    if (!Array.isArray(allComics) || !Array.isArray(allCharacters)) {
      throw new Error("JSONの最上位は配列にしてください。");
    }

    const comicCount = getPlayableComics().length;
    const characterCount = getRegisteredCharacters().length;
    const introductionCount = getAllIntroductions().length;

    $("comic-mode-button").disabled = comicCount < QUESTION_COUNT;
    $("character-mode-button").disabled = introductionCount < 1;
  } catch (error) {
    console.error("データを読み込めませんでした:", error);
  }
}

function startGame(mode) {
  currentMode = mode;
  currentIndex = 0;
  correctCount = 0;

  if (mode === "comic") {
    const playable = getPlayableComics();
    if (playable.length < QUESTION_COUNT) return;
    questions = shuffle(playable).slice(0, QUESTION_COUNT);
    activeQuestionCount = QUESTION_COUNT;
  } else {
    const available = getCharacterQuestions();
    if (available.length < 1) return;
    activeQuestionCount = Math.min(QUESTION_COUNT, available.length);
    questions = shuffle(available).slice(0, activeQuestionCount);
  }

  showScreen("quiz-screen");
  renderQuestion();
}

function makeEpisodeChoices(answerEpisode) {
  const otherEpisodes = allComics
    .map((item) => item.episode)
    .filter((episode) => Number.isInteger(episode) && episode !== answerEpisode);
  return shuffle([answerEpisode, ...shuffle([...new Set(otherEpisodes)]).slice(0, 3)]);
}

function normalizeDescription(description) {
  // 前後の空白・全角半角・末尾の句読点だけの違いも同じ紹介文として扱う。
  return String(description)
    .normalize("NFKC")
    .replace(/\s+/g, "")
    .replace(/[。、．.!！?？…]+$/u, "");
}

function makeCharacterChoices(answerIntroduction) {
  const character = answerIntroduction.character;
  const answerKey = normalizeDescription(answerIntroduction.description);
  const usedDescriptions = new Set([answerKey]);

  // まず別話数の実データから、正解や候補同士と内容が重複しないものを集める。
  const realDistractors = shuffle(
    character.introductions
      .filter((intro) =>
        intro &&
        Number.isInteger(intro.episode) && intro.episode > 0 &&
        intro.episode !== answerIntroduction.episode &&
        typeof intro.description === "string" && intro.description.trim()
      )
      .map((intro) => ({
        episode: intro.episode,
        character,
        description: intro.description.trim(),
        answerId: `${character.id}::${intro.episode}`
      }))
  );

  const distractors = [];
  for (const candidate of realDistractors) {
    const key = normalizeDescription(candidate.description);
    if (!key || usedDescriptions.has(key)) continue;
    usedDescriptions.add(key);
    distractors.push(candidate);
    if (distractors.length === 3) break;
  }

  // 実データだけで3件に満たない場合、episode のないダミー紹介文で補う。
  if (distractors.length < 3) {
    const dummyDistractors = shuffle(
      character.introductions
        .filter((intro) =>
          intro &&
          intro.episode === undefined &&
          typeof intro.description === "string" && intro.description.trim()
        )
        .map((intro, index) => ({
          character,
          description: intro.description.trim(),
          answerId: `${character.id}::dummy::${index}`
        }))
    );

    for (const candidate of dummyDistractors) {
      const key = normalizeDescription(candidate.description);
      if (!key || usedDescriptions.has(key)) continue;
      usedDescriptions.add(key);
      distractors.push(candidate);
      if (distractors.length === 3) break;
    }
  }

  return shuffle([answerIntroduction, ...distractors]);
}

function renderQuestion() {
  answered = false;
  const question = questions[currentIndex];
  $("question-number").textContent = `第${currentIndex + 1}問 / ${activeQuestionCount}問`;
  $("score").textContent = `正解 ${correctCount}`;
  $("progress-bar").style.width = `${(currentIndex / activeQuestionCount) * 100}%`;
  $("feedback").className = "feedback hidden";
  $("feedback").textContent = "";
  $("next-button").classList.add("hidden");
  $("post-link").classList.add("hidden");
  $("choices").innerHTML = "";

  // 紹介文当てクイズのヒント画像は、問題ごとに必ず閉じた状態へ戻す。
  $("hint-frame").classList.add("hidden");
  $("hint-button").textContent = "ヒントを見る";
  $("hint-button").classList.remove("hidden");
  $("hint-image").removeAttribute("src");
  $("hint-image").classList.remove("hidden");
  $("hint-image-fallback").classList.add("hidden");

  const isComic = currentMode === "comic";
  $("comic-frame").classList.toggle("hidden", !isComic);
  $("comic-question-title").classList.toggle("hidden", !isComic);
  $("character-question").classList.toggle("hidden", isComic);

  if (isComic) {
    $("comic-question-title").textContent = "これは何話でしょう？";
    const img = $("comic-image");
    const fallback = $("image-fallback");
    fallback.classList.add("hidden");
    img.classList.remove("hidden");
    img.onload = () => { img.classList.remove("hidden"); fallback.classList.add("hidden"); };
    img.onerror = () => { img.classList.add("hidden"); fallback.classList.remove("hidden"); };
    img.src = question.imageUrl;

    const postLink = $("post-link");
    postLink.textContent = "元の投稿を確認";
    if (question.postUrl) {
      postLink.href = question.postUrl;
    } else {
      postLink.href = `https://x.com/search?q=${encodeURIComponent(`from:13witch_Trials "${question.episode}"`)}`;
      postLink.textContent = "Xで該当話を検索";
    }

    makeEpisodeChoices(question.episode).forEach((episode) => {
      const button = document.createElement("button");
      button.className = "choice-button";
      button.textContent = `第${episode}話`;
      button.dataset.value = String(episode);
      button.addEventListener("click", () => chooseAnswer(episode, button));
      $("choices").appendChild(button);
    });
  } else {
    $("character-question-title").textContent = `第${question.episode}話に登場する${question.character.name}の紹介文はどれ？`;

    // 問題の話数に対応する漫画画像をヒントとして使用する。
    const hintComic = allComics.find((comic) =>
      Number(comic.episode) === question.episode && typeof comic.imageUrl === "string" && comic.imageUrl.trim()
    );
    $("hint-button").classList.toggle("hidden", !hintComic);
    if (hintComic) {
      $("hint-image").onload = () => {
        $("hint-image").classList.remove("hidden");
        $("hint-image-fallback").classList.add("hidden");
      };
      $("hint-image").onerror = () => {
        $("hint-image").classList.add("hidden");
        $("hint-image-fallback").classList.remove("hidden");
      };
      $("hint-image").src = hintComic.imageUrl;
      $("hint-button").onclick = () => {
        const opening = $("hint-frame").classList.contains("hidden");
        $("hint-frame").classList.toggle("hidden", !opening);
        $("hint-button").textContent = opening ? "ヒントを隠す" : "ヒントを見る";
      };
    }

    makeCharacterChoices(question).forEach((introduction) => {
      const button = document.createElement("button");
      button.className = "choice-button description-choice";
      button.textContent = introduction.description;
      button.dataset.value = introduction.answerId;
      button.addEventListener("click", () => chooseAnswer(introduction.answerId, button));
      $("choices").appendChild(button);
    });
  }
}

function chooseAnswer(selectedValue, selectedButton) {
  if (answered) return;
  answered = true;
  const question = questions[currentIndex];
  const answerValue = currentMode === "comic" ? String(question.episode) : question.answerId;
  const buttons = [...$("choices").querySelectorAll("button")];

  buttons.forEach((button) => {
    button.disabled = true;
    if (button.dataset.value === answerValue) button.classList.add("correct");
  });

  const feedback = $("feedback");
  if (String(selectedValue) === answerValue) {
    correctCount++;
    feedback.textContent = `正解！`;
    feedback.className = "feedback good";
  } else {
    selectedButton.classList.add("incorrect");
    feedback.textContent = currentMode === "comic"
      ? `不正解。正解は第${question.episode}話でした。`
      : `不正解。正解は${question.answerIntroduction}でした。`;
    feedback.className = "feedback bad";
  }

  $("score").textContent = `正解 ${correctCount}`;
  if (currentMode === "comic") $("post-link").classList.remove("hidden");
  $("progress-bar").style.width = `${((currentIndex + 1) / activeQuestionCount) * 100}%`;
  $("next-button").textContent = currentIndex === activeQuestionCount - 1 ? "結果を見る" : "次の問題へ";
  $("next-button").classList.remove("hidden");
}

function finishGame() {
  $("final-score").textContent = correctCount;
  $("final-total").textContent = ` / ${activeQuestionCount} 問正解`;
  const rate = correctCount / activeQuestionCount;
  const resultComment =
    rate === 1 ? "全問正解です...！" :
    rate >= 0.7 ? "あともう少しかも...！" :
    rate >= 0.4 ? "まだまだこれからです！" :
    "正しくない。";

  const modeTitle = currentMode === "comic" ? "「このあと、死にます。」話数当てクイズ" : "「このあと、死にます。」紹介文当てクイズ";
  $("result-mode").textContent = modeTitle;
  $("result-message").textContent = resultComment;

  const gameUrl = new URL(window.location.href);
  gameUrl.hash = "";

  const shareText = [
    `${modeTitle}`,
    `${activeQuestionCount}問中 ${correctCount}問正解！`,
    resultComment,
    ""
  ].join("\n");
  $("share-x-button").href = `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${gameUrl.toString()}`;
  showScreen("result-screen");
}

function nextQuestion() {
  currentIndex++;
  if (currentIndex < activeQuestionCount) renderQuestion();
  else finishGame();
}

$("comic-mode-button").addEventListener("click", () => startGame("comic"));
$("character-mode-button").addEventListener("click", () => startGame("character"));
$("retry-button").addEventListener("click", () => startGame(currentMode));
$("home-button").addEventListener("click", () => showScreen("home-screen"));
$("next-button").addEventListener("click", nextQuestion);
loadData();
