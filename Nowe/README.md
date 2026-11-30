# Nowe — Sensei wyniki / scoring (ta iteracja)

Tu trzymamy **nowe pliki** z tej pracy. Fragmenty w starych plikach są oznaczone komentarzami `NOWE START` / `NOWE END` (albo `NOWE:`).

## Podział: front vs backend vs mock

| Warstwa | Gdzie | Co |
|--------|--------|-----|
| **Frontend (przeglądarka)** | `frontend/` — oznaczone `NOWE` | UI wyników: Lab results, Sensei progress, Final snapshot, tabela cohort + observe; restyl PJASamurai w `style.css` |
| **Plugin mock (front wtyczki)** | `mocks/plugin-mock.html` — oznaczone | Panel Lab/Turn score, cele, „Tutor pisze…”, passthrough `reply` + scoring |
| **Backend (Spring)** | **`Nowe/main/.../TutorProgressController.java`** (ten folder) + fragmenty w `AiClient` / `AssignmentStore` | Endpointy progress / summary / tutor-results / observe |
| **Mock AI** | `mocks/mock-ai.js` — oznaczone | Losowe? **Nie** — deterministyczny scoring, cele `g1→g2→g3`, `grade_payload` |
| **Testy** | **`Nowe/test/.../TutorProgressApiTest.java`** | Progress bez wymyślonych ocen, passthrough scoringu, puste wiersze cohortu |
| **Diag** | `Nowe/compose.logging.yaml` | Opcjonalny DEBUG HTTP (nie jest potrzebny do smoke) |

Pakiet Java zostaje `pl.edu.pjasensei.tutor`, żeby mieć dostęp do package-private `AiClient` / `TutorSessions`. Gradle i Docker (`COPY Nowe`) kompilują `Nowe/main` i `Nowe/test`.

---

## Jak przetestować ręcznie (krok po kroku)

### 0. Start

1. Włącz **Docker Desktop**.
2. W katalogu repo (porty 8080/2222 mogą być zajęte — wtedy jak poniżej):

```powershell
$env:CADDY_HTTP_PORT='8081'
$env:GITEA_SSH_PORT='2223'
# Ważne do scoringu z mocka (cele g1–g3). Domyślne .env.example wskazuje na host:8000.
$env:AI_URL='http://mocks:8090/ai'
docker compose --env-file .env.example up --build
```

3. Otwieraj **`http://localhost:8081`** (nie `127.0.0.1` — mock IdP odrzuca inny origin).  
   Plugin: `http://localhost:8081/plugin-mock`  
4. Konta (hasło zawsze `password`): instructor `jkowalski`, student `s17001`.

### 1. Frontend — instructor wysyła Assignment

1. Zaloguj się jako `jkowalski`.
2. **Send an Assignment** → **Refresh** (musi pojawić się grupa `17c`).
3. Title np. `Lab Sensei Scoring`, URL `https://github.com/octocat/Hello-World`, zaznacz `s17001` → Send.
4. W sidebarze **Sent Assignments** otwórz Assignment — przed chatem studenta: `no session`, średnia pusta.

### 2. Frontend — student: progress + Lab results + summary

1. Wyloguj / zaloguj jako `s17001`.
2. Otwórz Assignment → panel **Sensei progress** (`lab_score`, cele; na starcie często `0/10`, `not_started`).
3. Sidebar → **Lab results** → karta z score / statusem (albo „no score yet”).
4. **Request summary** → **Final snapshot** tylko gdy API zwróci `grade_payload` (nigdy losowy score).

### 3. Plugin mock — chat + scoring

1. `http://localhost:8081/plugin-mock` → Sign in jako `s17001`.
2. Tab **Chat** → wybierz Assignment → wyślij kilka wiadomości.
3. Sprawdź: „Tutor pisze…”, dymek z `reply`, Lab/Turn score, cele, przy „daj kod” / bloku kodu — **penalty applied**.
4. Cele powinny rosnąć z liczbą tur (`g1` → `g2` → `g3`).

### 4. Frontend — instructor cohort po chacie

1. Jako `jkowalski` odśwież Sent Assignment.
2. Średnia + wiersz `s17001` z `labScore` / celami.
3. **View** → observe: prompt scores (+ ewentualny `grade_payload`).

### 5. Testy automatyczne (opcjonalnie, JDK 25)

Na hoście bez JDK 25:

```powershell
docker run --rm `
  -v "${PWD}:/src" -w /src `
  -v "//var/run/docker.sock:/var/run/docker.sock" `
  -e TESTCONTAINERS_HOST_OVERRIDE=host.docker.internal `
  eclipse-temurin:25-jdk `
  bash -c "./gradlew --no-daemon test --tests pl.edu.pjasensei.tutor.TutorProgressApiTest --tests pl.edu.pjasensei.tutor.TutorSessionApiTest"
```

### Reset danych

```powershell
docker compose --env-file .env.example down -v
# potem znowu up --build z tymi samymi env (porty + AI_URL)
```

---

## Propozycja: zawsze pierwsze „zadanie testowe” (smoke + demo)

Tak — warto mieć **jedno stałe Assignment demo** na start każdej sesji / prezentacji:

1. **Nazwa:** np. `Demo Sensei Scoring`  
2. **Źródło:** publiczny, mały repo (np. `octocat/Hello-World`) z hostów z `SOURCE_REPOSITORY_HOSTS`  
3. **Skrypt prezentacji (2–3 min):**  
   - Instructor Refresh → wyślij do `s17001`  
   - Student: otwórz lab → widać 0/10  
   - Plugin: 2–3 wiadomości → cele i Turn score  
   - Instructor: tabela + View  

To jednocześnie **weryfikuje stack** (Docker, IdP, Spring, mock AI, Gitea) i **pokazuje feature**.  
Można to spisać jako issue `ready-for-human` / checklist w README lub osobny `Nowe/SMOKE.md` — ten plik już zawiera kroki powyżej.
