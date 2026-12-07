# Co zmieniliśmy (prosty opis)

Krótki przewodnik po zmianach w **PJASensei_VIBE** (ten PR) oraz powiązanych zmianach w **PJA-Sensei-AI** (osobne repo).

---

## 1. Nowy wygląd frontendu (Samurai)

**Po co:** strona ma wyglądać jak marka „Samurai” (czerń + czerwień, japoński klimat), bez generycznych emoji i „AI look”.

**Pliki:**
- `frontend/index.html` — struktura strony, hero, sekcje, modal SSH
- `frontend/style.css` — motyw, typografia, animacje
- `frontend/app.js` — logika UI (m.in. kreator SSH, motyw jasny/ciemny)

**Fragment (marka w gate logowania):**

```html
<p class="mark"><span>悟</span> Samurai</p>
<p>Zaloguj się, aby otworzyć kursy, ćwiczenia i kreator klucza SSH.</p>
<button class="primary" @click="signIn">Zaloguj się</button>
```

---

## 2. Kreator klucza SSH (tutorial krok po kroku)

**Po co:** student nie zgaduje, jak dodać klucz — 4 kroki z komendami pod Windows / macOS / Linux.

**Pliki:**
- `frontend/index.html` — modal `#ssh-title`, panele kroków 1–4
- `frontend/app.js` — `sshMode`, `sshStep`, `sshOs`, komendy `sshGenerateCommand` / `sshCopyCommand`
- `frontend/style.css` — style wizarda (`.wizard`, `.wizard-step`, `.cmd-box`)

**Jak działa:**
1. Po co klucz  
2. Wygeneruj (`ssh-keygen …`)  
3. Skopiuj `.pub` (inna komenda per OS)  
4. Wklej klucz publiczny → `POST /api/ssh-keys`

**Fragment (komendy per system):**

```javascript
get sshCopyCommand() {
  if (this.sshOs === "windows") {
    return "Get-Content $env:USERPROFILE\\.ssh\\id_ed25519.pub | Set-Clipboard";
  }
  if (this.sshOs === "mac") {
    return "pbcopy < ~/.ssh/id_ed25519.pub";
  }
  return "cat ~/.ssh/id_ed25519.pub";
}
```

---

## 3. Spring przekazuje Bearer JWT do AI

**Po co:** gdy AI wymaga logowania (Cognito / mock IdP), Spring nie może wołać AI „anonimowo”. Token studenta idzie dalej jako `Authorization: Bearer …`.

**Pliki (zmienione, nie nowe):**
- `src/main/java/pl/edu/pjasensei/tutor/AiClient.java`
- `src/main/java/pl/edu/pjasensei/tutor/TutorSessionController.java`
- `src/main/java/pl/edu/pjasensei/tutor/TutorSessions.java`

**Fragment:**

```java
String createSession(String accessToken) {
    var session = http.post()
            .uri("/conversations")
            .contentType(MediaType.APPLICATION_JSON)
            .header(HttpHeaders.AUTHORIZATION, bearer(accessToken))
            .body(NEW_SESSION)
            .retrieve()
            .body(JsonNode.class);
    // …
}
```

---

## 4. (Osobne repo) PJA-Sensei-AI — auth Cognito + UI testowe

Te zmiany **nie są w tym PR** (leżą w repozytorium AI), ale działają razem ze Springiem:

| Plik | Co robi |
|------|---------|
| `app/api/auth.py` | Weryfikacja JWT przez JWKS Cognito (albo HS256 lokalnie) |
| `app/core/config.py` | `IDENTITY_*`, `extra="ignore"` dla wspólnego `.env` z VIBE |
| `app/static/index.html` | UI AI tylko do testów |
| `.env.example` / `README.md` | Jak podłączyć Cognito i cloud LLM |
| `requirements.txt` | `PyJWT[crypto]` |

Wspólny plik `.env` (lokalnie, **nie commitować**) łączy Cognito + klucze Gemini/Ollama.

---

## 5. Git ignore — sekrety zostają lokalnie

W `.gitignore` trzymamy m.in.:

```
.env
.env.*
!.env.example
```

Nie wrzucamy haseł, kluczy AWS ani `CLOUD_LLM_API_KEY` do Gita.

---

## Jak to przetestować lokalnie

1. Skopiuj `.env.example` → `.env` (VIBE) i uzupełnij Cognito / `AI_URL`.
2. Uruchom stack VIBE (`podman compose` / Docker) + serwis AI na `:8000`.
3. Zaloguj się kontem Cognito → otwórz **Klucz SSH** → przejdź 4 kroki kreatora.
4. W AI (lub przez Spring tutor) wyślij wiadomość z `cloud: true` na przykładowy assignment — model cloud powinien odpowiedzieć sokratycznie.
