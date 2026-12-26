import { initializeApp } from "https://www.gstatic.com/firebasejs/12.6.0/firebase-app.js";

import {
    getAuth,
    createUserWithEmailAndPassword,
    signInWithEmailAndPassword,
    sendPasswordResetEmail,
    signOut,
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js";

import {
    getFirestore,
    collection,
    getDocs,
    query,
    where,
    orderBy,
    doc,
    getDoc,
    setDoc,
    runTransaction,
    onSnapshot,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.6.0/firebase-firestore.js";

const firebaseConfig = {
    apiKey: "AIzaSyA22YItDcnqKuq6wOKCVZGmq9sCCrFzars",
    authDomain: "livequiz-7fdbd.firebaseapp.com",
    projectId: "livequiz-7fdbd",
    storageBucket: "livequiz-7fdbd.firebasestorage.app",
    messagingSenderId: "1035915651349",
    appId: "1:1035915651349:web:eb8ec957c47ffd911d211c",
    measurementId: "G-YH43BF0C1G"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

const $ = id => document.getElementById(id);

let student = null;
let studentProfile = null;
let quizId = null;

let questionList = [];
let questionIndex = -1;
let currentQuestionId = null;
let selectedAnswer = null;

let quizStartedAt = null;
let quizDuration = 30;

let timerInterval = null;
let quizUnsubscribe = null;
let questionListenerUnsubscribe = null;
let answerListenerUnsubscribe = null;

let submittedQuestionIds = new Set();
let score = 0;
let lastDisplayedIndex = -1;
let currentQuizData = null;

const authSections = [
    "registerSection",
    "loginSection",
    "forgotSection",
    "joinSection"
];

function showAuthSection(id) {
    authSections.forEach(x => {
        $(x).classList.toggle("hidden", x !== id);
    });
}

function showMessage(id, message) {
    $(id).textContent = message;
    $(id).classList.remove("hidden");
}

function clearMessage(id) {
    $(id).textContent = "";
    $(id).classList.add("hidden");
}

function stopQuestionTimer() {
    if (timerInterval) {
        clearInterval(timerInterval);
        timerInterval = null;
    }
}

function stopQuizListeners() {
    stopQuestionTimer();

    if (quizUnsubscribe) quizUnsubscribe();
    if (questionListenerUnsubscribe) questionListenerUnsubscribe();
    if (answerListenerUnsubscribe) answerListenerUnsubscribe();

    quizUnsubscribe = null;
    questionListenerUnsubscribe = null;
    answerListenerUnsubscribe = null;

    questionList = [];
    submittedQuestionIds.clear();

    lastDisplayedIndex = -1;
    questionIndex = -1;
    currentQuestionId = null;
    selectedAnswer = null;
    quizStartedAt = null;

    $("answerOptions").innerHTML = "";
    $("questionProgress").innerHTML = "";
    $("progressFill").style.width = "0%";
    $("progressText").textContent = "0 of 0 questions submitted";
    $("progressPercent").textContent = "0%";
    $("submitAnswerBtn").disabled = true;
    $("submitAnswerBtn").textContent = "Submit Answer";
    $("submitAnswerBtn").classList.remove("hidden");
}

// NAVIGATION

$("showLoginBtn").onclick = () => showAuthSection("loginSection");
$("showRegisterBtn").onclick = () => showAuthSection("registerSection");
$("forgotBtn").onclick = () => showAuthSection("forgotSection");
$("backLoginBtn").onclick = () => showAuthSection("loginSection");

// REGISTER

$("registerForm").addEventListener("submit", async e => {
    e.preventDefault();

    const name = $("registerName").value.trim();
    const phone = $("registerPhone").value.trim();
    const email = $("registerEmail").value.trim().toLowerCase();
    const password = $("registerPassword").value;

    const btn = $("registerBtn");
    btn.disabled = true;
    btn.textContent = "Creating account...";

    try {
        const credential = await createUserWithEmailAndPassword(
            auth, email, password
        );

        const uid = credential.user.uid;
        let assignedId;

        await runTransaction(db, async transaction => {
            const counterRef = doc(db, "counters", "students");
            const counterSnap = await transaction.get(counterRef);

            const nextId = counterSnap.exists()
                ? Number(counterSnap.data().nextId || 1001)
                : 1001;

            assignedId = nextId;

            transaction.set(
                counterRef,
                { nextId: nextId + 1 },
                { merge: true }
            );

            transaction.set(doc(db, "students", uid), {
                uid,
                studentId: assignedId,
                name,
                phone,
                email,
                createdAt: serverTimestamp()
            });
        });

        student = credential.user;

        studentProfile = {
            uid,
            studentId: assignedId,
            name,
            phone,
            email
        };

        $("registerForm").reset();
        enterStudentPortal();

        alert("Registration successful! Student ID: " + assignedId);

    } catch (error) {
        showMessage("registerMessage", error.code + ": " + error.message);
    } finally {
        btn.disabled = false;
        btn.textContent = "Create Account";
    }
});

// LOGIN

$("loginForm").addEventListener("submit", async e => {
    e.preventDefault();

    const btn = $("loginBtn");
    btn.disabled = true;
    btn.textContent = "Logging in...";

    try {
        const credential = await signInWithEmailAndPassword(
            auth,
            $("loginEmail").value.trim().toLowerCase(),
            $("loginPassword").value
        );

        student = credential.user;

        const profileSnap = await getDoc(
            doc(db, "students", student.uid)
        );

        if (!profileSnap.exists()) {
            throw new Error("Student profile not found.");
        }

        studentProfile = profileSnap.data();

        $("loginForm").reset();
        enterStudentPortal();

    } catch (error) {
        showMessage("loginMessage", error.message);
    } finally {
        btn.disabled = false;
        btn.textContent = "Login";
    }
});

// FORGOT PASSWORD

$("forgotForm").addEventListener("submit", async e => {
    e.preventDefault();

    const btn = $("resetBtn");
    btn.disabled = true;

    try {
        await sendPasswordResetEmail(
            auth,
            $("resetEmail").value.trim().toLowerCase()
        );

        showMessage(
            "resetMessage",
            "Password reset link sent. Check your email."
        );

    } catch (error) {
        showMessage("resetMessage", error.message);
    } finally {
        btn.disabled = false;
    }
});

// RESTORE SESSION

onAuthStateChanged(auth, async user => {
    student = user;

    if (user) {
        try {
            const snap = await getDoc(
                doc(db, "students", user.uid)
            );

            if (snap.exists()) {
                studentProfile = snap.data();
                enterStudentPortal();
            } else {
                studentProfile = null;
                $("accountBar").classList.add("hidden");
                showAuthSection("loginSection");
            }

        } catch (error) {
            showMessage("loginMessage", error.message);
        }

    } else {
        studentProfile = null;
        $("accountBar").classList.add("hidden");
        showAuthSection("loginSection");
    }
});

function enterStudentPortal() {
    $("accountBar").classList.remove("hidden");

    $("profileName").textContent = studentProfile.name || "";
    $("profileStudentId").textContent = studentProfile.studentId || "";

    $("quizStudentId").textContent = studentProfile.studentId || "—";

    $("waitingSection").classList.add("hidden");
    $("quizSection").classList.add("hidden");
    $("resultSection").classList.add("hidden");

    showAuthSection("joinSection");
}

// LOGOUT

$("logoutBtn").onclick = async () => {
    stopQuizListeners();

    try {
        await signOut(auth);

        student = null;
        studentProfile = null;
        quizId = null;

        $("accountBar").classList.add("hidden");
        $("waitingSection").classList.add("hidden");
        $("quizSection").classList.add("hidden");
        $("resultSection").classList.add("hidden");

        showAuthSection("loginSection");

    } catch (error) {
        alert(error.message);
    }
};

// JOIN QUIZ

$("joinForm").addEventListener("submit", async e => {
    e.preventDefault();

    if (!student || !studentProfile) return;

    const roomCode = $("roomCode").value.trim().toUpperCase();

    const btn = $("joinBtn");
    btn.disabled = true;
    btn.textContent = "Joining...";

    clearMessage("joinMessage");

    try {
        const q = query(
            collection(db, "quizzes"),
            where("roomCode", "==", roomCode)
        );

        const snapshot = await getDocs(q);

        if (snapshot.empty) {
            showMessage("joinMessage", "Quiz room not found.");
            return;
        }

        const quizDoc = snapshot.docs[0];
        const quizData = quizDoc.data();

        if (quizData.status === "finished") {
            showMessage("joinMessage", "This quiz has already finished.");
            return;
        }

        quizId = quizDoc.id;

        await setDoc(
            doc(db, "quizzes", quizId, "students", student.uid),
            {
                uid: student.uid,
                studentId: studentProfile.studentId,
                name: studentProfile.name,
                email: studentProfile.email,
                joinedAt: serverTimestamp()
            },
            { merge: true }
        );

        $("joinForm").reset();
        $("waitingRoomCode").textContent = roomCode;

        joinSectionHide();

        stopQuizListeners();
        listenToQuiz();

    } catch (error) {
        showMessage(
            "joinMessage",
            "Unable to join quiz: " + error.message
        );
    } finally {
        btn.disabled = false;
        btn.textContent = "Join Quiz";
    }
});

function joinSectionHide() {
    $("joinSection").classList.add("hidden");
    $("waitingSection").classList.remove("hidden");
}

// LISTEN TO QUIZ

function listenToQuiz() {
    if (quizUnsubscribe) quizUnsubscribe();

    quizUnsubscribe = onSnapshot(
        doc(db, "quizzes", quizId),

        async snapshot => {
            if (!snapshot.exists()) {
                $("waitingStatus").textContent = "Quiz not found.";
                return;
            }

            const quiz = snapshot.data();
            currentQuizData = quiz;

            if (quiz.status === "waiting") {
                stopQuestionTimer();
                quizStartedAt = null;

                $("waitingSection").classList.remove("hidden");
                $("quizSection").classList.add("hidden");

                $("waitingStatus").textContent =
                    "Waiting for admin to start the quiz...";

                return;
            }

            if (quiz.status === "live") {
                $("waitingSection").classList.add("hidden");
                $("quizSection").classList.remove("hidden");

                $("quizClass").textContent =
                    quiz.className || quiz.class || "Not specified";

                $("quizSubject").textContent =
                    quiz.subject || "Not specified";

                quizDuration = Math.max(1, Number(quiz.seconds) || 30);

                if (!questionListenerUnsubscribe) {
                    await loadQuestions();
                    listenToSubmittedAnswers();
                }

                if (quiz.startedAt) {
                    const newStart = quiz.startedAt.toMillis
                        ? quiz.startedAt.toMillis()
                        : new Date(quiz.startedAt).getTime();

                    if (quizStartedAt !== newStart) {
                        quizStartedAt = newStart;
                        lastDisplayedIndex = -1;
                        startQuestionTimer();
                    }

                } else {
                    stopQuestionTimer();
                    quizStartedAt = null;

                    $("timer").textContent = "Waiting...";
                    $("questionText").textContent =
                        "Waiting for Admin to start the quiz...";
                }

                return;
            }

            if (quiz.status === "finished") {
                stopQuestionTimer();

                $("waitingSection").classList.add("hidden");
                $("quizSection").classList.add("hidden");

                await showResults();
            }
        },

        error => {
            console.error("QUIZ LISTENER ERROR:", error);

            $("waitingStatus").textContent =
                "Quiz update error: " + error.message;
        }
    );
}

// LOAD QUESTIONS

async function loadQuestions() {
    const questionsRef = collection(
        db,
        "quizzes",
        quizId,
        "questions"
    );

    const questionsQuery = query(
        questionsRef,
        orderBy("createdAt", "asc")
    );

    questionListenerUnsubscribe = onSnapshot(
        questionsQuery,

        snapshot => {
            questionList = snapshot.docs.map(item => ({
                id: item.id,
                ...item.data()
            }));

            updateQuestionProgress();

            if (!questionList.length) {
                $("questionText").textContent = "Waiting for questions...";
                $("answerOptions").innerHTML = "";
                $("submitAnswerBtn").disabled = true;
                return;
            }

            if (quizStartedAt) {
                updateQuestionFromTime();
            } else {
                $("questionText").textContent =
                    "Questions loaded. Waiting for Admin to start...";
            }
        },

        error => {
            console.error("QUESTION ERROR:", error);

            $("questionText").textContent =
                "Unable to load questions: " + error.message;
        }
    );
}

// SUBMITTED ANSWERS

function listenToSubmittedAnswers() {
    if (answerListenerUnsubscribe) return;

    const answersQuery = query(
        collection(db, "quizzes", quizId, "answers"),
        where("uid", "==", student.uid)
    );

    answerListenerUnsubscribe = onSnapshot(
        answersQuery,

        snapshot => {
            submittedQuestionIds.clear();

            snapshot.forEach(item => {
                submittedQuestionIds.add(item.data().questionId);
            });

            updateQuestionProgress();

            if (
                currentQuestionId &&
                submittedQuestionIds.has(currentQuestionId)
            ) {
                hasSubmittedCurrentQuestion();
            }
        },

        error => console.error("ANSWER LISTENER ERROR:", error)
    );
}

// TIMER

function startQuestionTimer() {
    stopQuestionTimer();

    updateQuestionFromTime();

    timerInterval = setInterval(
        updateQuestionFromTime,
        250
    );
}

function updateQuestionFromTime() {
    if (!quizStartedAt || !questionList.length) return;

    const elapsed = Math.max(
        0,
        Date.now() - quizStartedAt
    );

    const duration = quizDuration * 1000;

    const index = Math.floor(elapsed / duration);

    if (index >= questionList.length) {
        stopQuestionTimer();

        $("timer").textContent = "Completed";
        $("questionNumber").textContent = "All questions completed";

        $("questionText").textContent =
            "All questions completed. Waiting for Admin to finish the quiz.";

        $("answerOptions").innerHTML = "";
        $("submitAnswerBtn").disabled = true;
        $("submitAnswerBtn").classList.add("hidden");

        return;
    }

    $("submitAnswerBtn").classList.remove("hidden");

    if (index !== lastDisplayedIndex) {
        lastDisplayedIndex = index;
        showQuestion(index);
    }

    const remaining = Math.ceil(
        (duration - (elapsed % duration)) / 1000
    );

    const minutes = Math.floor(remaining / 60);
    const seconds = remaining % 60;

    $("timer").textContent =
        String(minutes).padStart(2, "0") +
        ":" +
        String(seconds).padStart(2, "0");

    $("timer").classList.toggle(
        "time-warning",
        remaining <= 5
    );

    updateQuestionProgress();
}

// PROGRESS BAR

function updateQuestionProgress() {
    const total = questionList.length;

    const completed = questionList.filter(question =>
        submittedQuestionIds.has(question.id)
    ).length;

    const percent = total
        ? Math.round((completed / total) * 100)
        : 0;

    $("progressFill").style.width = percent + "%";

    $("progressText").textContent =
        completed + " of " + total + " questions submitted";

    $("progressPercent").textContent = percent + "%";

    const container = $("questionProgress");
    container.innerHTML = "";

    questionList.forEach((question, index) => {
        const item = document.createElement("div");

        item.className = "progress-item";

        if (submittedQuestionIds.has(question.id)) {
            item.classList.add("submitted");
        }

        if (index === questionIndex) {
            item.classList.add("current");
        }

        item.title = "Question " + (index + 1);

        container.appendChild(item);
    });
}

// SHOW QUESTION

function showQuestion(index) {
    const question = questionList[index];

    if (!question) return;

    questionIndex = index;
    currentQuestionId = question.id;
    selectedAnswer = null;

    const alreadySubmitted =
        submittedQuestionIds.has(question.id);

    $("questionNumber").textContent =
        "Question " + (index + 1) + " of " + questionList.length;

    $("questionText").textContent =
        question.question || "Question not available";

    const container = $("answerOptions");
    container.innerHTML = "";

    Object.entries(question.options || {}).forEach(([key, value]) => {
        const button = document.createElement("button");

        button.type = "button";
        button.textContent = key + ". " + value;
        button.disabled = alreadySubmitted;

        button.onclick = () => {
            if (
                submittedQuestionIds.has(question.id) ||
                currentQuestionId !== question.id
            ) return;

            selectedAnswer = key;

            container.querySelectorAll("button").forEach(btn => {
                btn.classList.remove("selected");
            });

            button.classList.add("selected");

            $("submitAnswerBtn").disabled = false;
        };

        container.appendChild(button);
    });

    $("submitAnswerBtn").disabled = alreadySubmitted;

    $("submitAnswerBtn").textContent =
        alreadySubmitted ? "Submitted" : "Submit Answer";

    $("answerMessage").classList.toggle(
        "hidden",
        !alreadySubmitted
    );

    $("answerMessage").textContent = alreadySubmitted
        ? "Your answer has been submitted."
        : "Select an option and submit your answer.";

    updateQuestionProgress();
}

function hasSubmittedCurrentQuestion() {
    $("submitAnswerBtn").disabled = true;
    $("submitAnswerBtn").textContent = "Submitted";

    $("answerOptions").querySelectorAll("button").forEach(button => {
        button.disabled = true;
    });

    $("answerMessage").textContent =
        "Your answer has been submitted.";

    $("answerMessage").classList.remove("hidden");
}

// SUBMIT ANSWER

$("submitAnswerBtn").onclick = async () => {
    if (
        !selectedAnswer ||
        !currentQuestionId ||
        submittedQuestionIds.has(currentQuestionId)
    ) return;

    const questionId = currentQuestionId;
    const answer = selectedAnswer;

    const btn = $("submitAnswerBtn");

    btn.disabled = true;
    btn.textContent = "Submitting...";

    try {
        const answerRef = doc(
            db,
            "quizzes",
            quizId,
            "answers",
            student.uid + "_" + questionId
        );

        await setDoc(answerRef, {
            uid: student.uid,
            studentId: studentProfile.studentId,
            questionId,
            answer,
            submittedAt: serverTimestamp()
        });

        submittedQuestionIds.add(questionId);
        selectedAnswer = null;

        $("answerOptions").querySelectorAll("button").forEach(option => {
            option.disabled = true;
        });

        btn.textContent = "Submitted";

        $("answerMessage").textContent =
            "Answer submitted successfully!";

        $("answerMessage").classList.remove("hidden");

        updateQuestionProgress();

    } catch (error) {
        alert("Unable to submit answer: " + error.message);

        btn.disabled = false;
        btn.textContent = "Submit Answer";
    }
};

// RESULTS AND LEADERBOARD

async function showResults() {
    $("resultSection").classList.remove("hidden");
    $("waitingSection").classList.add("hidden");
    $("quizSection").classList.add("hidden");

    try {
        const [
            answersSnapshot,
            questionsSnapshot,
            studentsSnapshot
        ] = await Promise.all([
            getDocs(collection(db, "quizzes", quizId, "answers")),
            getDocs(collection(db, "quizzes", quizId, "questions")),
            getDocs(collection(db, "quizzes", quizId, "students"))
        ]);

        const questions = {};

        questionsSnapshot.forEach(item => {
            questions[item.id] = item.data();
        });

        const leaderboard = [];

        studentsSnapshot.forEach(item => {
            const data = item.data();

            let total = 0;
            const seen = new Set();

            answersSnapshot.forEach(answerDoc => {
                const answer = answerDoc.data();

                if (
                    answer.uid === data.uid &&
                    !seen.has(answer.questionId)
                ) {
                    seen.add(answer.questionId);

                    const question = questions[answer.questionId];

                    if (
                        question &&
                        answer.answer === question.correctAnswer
                    ) {
                        total++;
                    }
                }
            });

            leaderboard.push({
                name: data.name || "Student",
                studentId: data.studentId || "—",
                score: total
            });
        });

        leaderboard.sort((a, b) => b.score - a.score);

        const own = leaderboard.find(
            item => item.studentId === studentProfile.studentId
        );

        score = own ? own.score : 0;

        $("finalScore").textContent = score;
        $("leaderboard").innerHTML = "";

        let previousScore = null;
        let rank = 0;

        leaderboard.forEach((item, index) => {
            if (item.score !== previousScore) {
                rank = index + 1;
            }

            previousScore = item.score;

            const div = document.createElement("div");
            div.className = "rank";

            const name = document.createElement("span");
            name.textContent =
                rank + ". ID " + item.studentId + " - " + item.name;

            const points = document.createElement("strong");
            points.textContent = item.score + " Points";

            div.append(name, points);

            $("leaderboard").appendChild(div);
        });

    } catch (error) {
        console.error("RESULT ERROR:", error);

        $("leaderboard").textContent =
            "Could not load leaderboard: " + error.message;
    }
}

window.addEventListener("beforeunload", stopQuizListeners);
