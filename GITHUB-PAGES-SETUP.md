# Vice Coast – GitHub Pages Update (wichtig nach dem ZIP-Upload)

Wenn nach dem Hochladen noch die **alte** Version zu sehen ist (oder „Build Setup Required“),
liegt das an einem dieser Punkte:

1. **Im Repo fehlt der Ordner `src/`** – dann kann nichts gebaut werden.
2. **GitHub Pages steht auf „Deploy from a branch“** und liefert den rohen Quellcode aus.
3. Der Workflow ist rot – dann steht im Log des „build“-Jobs, welcher Schritt klemmt.

Der Workflow inzwischen selbstheilend: Er schreibt bei jedem erfolgreichen Build zusätzlich
eine fertige Einzeldatei (`dist/vice-coast-1zu1.html`) nach **`docs/index.html`**. Damit
funktioniert die Seite in **beiden** Pages-Modi:

- **GitHub Actions** → offizieller Weg (Artifact `github-pages`, ca. 1,5 MB).
- **Deploy from a branch → `main` → `/docs`** → Branch-Deploy liefert `docs/index.html` aus.

---

## 0. Der häufigste Fall: falscher Pages-Modus („pages build and deployment“ ist grün!)

Im Reiter **Actions** steht ein grüner Lauf namens **„pages build and deployment“**. Das ist
**nicht** der eigene Build, sondern GitHubs automatischer Branch-Deploy: Er veröffentlicht den
Quellcode roh (daher die Meldung „Build Setup Required“).

**So umstellen – Variante A (empfohlen, GitHub Actions):**

1. Direkt öffnen: `https://github.com/DEIN-NAME/DEIN-REPO/settings/pages`
   (Repo → Reiter **Settings** ganz oben → linke Leiste unter „Code and automation“ → **Pages**)
2. Abschnitt **Build and deployment** → Dropdown **Source**
3. Dort steht „Deploy from a branch“ → umstellen auf **GitHub Actions**
   (falls das Dropdown ausgegraut ist: Seite neu laden)
4. Danach im Reiter **Actions** den Workflow **„Deploy Vice Coast to GitHub Pages“** →
   **Run workflow** starten (oder einfach neu committen).
   Erfolgreich = Artifact **„github-pages“** ist ca. **1,5 MB** groß, nicht 50 KB.

**Variante B (wenn „GitHub Actions“ nicht klappt):**

**Source: „Deploy from a branch“ → Branch `main` → Folder `/docs`** → **Save**.
Voraussetzung: Der Workflow ist einmal grün durchgelaufen (er legt `docs/index.html` an).
Danach liefert schon der „pages build and deployment“ die fertige App aus.

---

## 1. Prüfen, ob der eigene Workflow im Repo ist und was er sagt

GitHub → dein Repo → Reiter **Actions**.

- **Es gibt keinen Eintrag „Deploy Vice Coast to GitHub Pages“** → der Ordner `.github` fehlt.
  Weiter mit Schritt 2.
- **Roter Lauf** → Lauf öffnen → Job **build** → der Schritt mit ❌ zeigt die Ursache:
  - „Projektordner finden“ bzw. Hinweis „Kein Quellcode“ → `src/` fehlt im Repo (Schritt 4).
  - „Install dependencies“ / „Build production bundle“ → Fehlermeldung notieren.
- **Es gibt nur „pages build and deployment“** → Schritt 0 oben.

## 2. Workflow-Datei direkt auf GitHub anlegen oder aktualisieren

1. Im Repo: **Add file → Create new file**
2. Als Dateinamen exakt eingeben: `.github/workflows/deploy.yml`
   (die Schrägstriche erzeugen die Ordner automatisch)
3. Den kompletten Inhalt von **`deploy-workflow.yml`** (im Projekt-Hauptordner, nicht versteckt)
   ab der Zeile `name:` einfügen.
4. **Commit changes** – danach startet der erste Build automatisch.

Gibt es die Datei schon: Datei öffnen → Stift-Symbol (Edit) → alles markieren → Inhalt aus
`deploy-workflow.yml` einfügen → **Commit changes**.

## 3. Pages-Quelle einstellen

Repo → **Settings → Pages → Build and deployment → Source**.

- **GitHub Actions** (offizieller Weg, siehe Schritt 0, Variante A) oder
- **Deploy from a branch → `main` → `/docs`** (Fallback, siehe Schritt 0, Variante B).

Nach dem Umstellen einmal **Run workflow** im Actions-Tab starten.

## 4. Projektordner im Repo (häufigster Build-Fehler: „Failed to resolve /src/main.tsx“)

Der Workflow findet das Projekt **automatisch**, auch wenn es in einem Unterordner liegt
(z. B. `yeah-gta6/`). Voraussetzung: `index.html`, `package.json`, `vite.config.ts` und der
Ordner `src/` liegen **zusammen im selben Ordner**.

- Fehler „Failed to resolve /src/main.tsx from .../index.html“ oder Hinweis „Kein Quellcode“
  → im selben Ordner wie die `index.html` fehlt der `src/`-Ordner.
- **Ordner hochladen (Desktop-Browser):** ZIP entpacken → im GitHub-Repo **Add file → Upload
  files** → die Ordner `src` und `public` (und `.github`, falls sichtbar) mit der Maus ins
  Upload-Feld **ziehen**. Nicht über „choose your files“ auswählen – dort lassen sich keine
  Ordner markieren. Danach müssen im Tab **Code** die Ordner `src`, `public` und `.github`
  oben in der Liste stehen.
- Der Workflow läuft nur bei Push auf **`main`** oder **`master`**. Heißt dein Branch anders,
  ergänze ihn in `on.push.branches`.

## 5. Erkennen, ob die neue Version live ist

Der Titelbildschirm zeigt unten links eine Zeile wie:

```
● Build 17.12. 15:43
```

- Zahl aktualisiert sich nach jedem erfolgreichen Deploy → neue Version ist live.
- Bleibt die Zahl alt oder fehlt die Zeile → es läuft noch die alte Veröffentlichung.

Zusätzlich hilft ein harter Reload: **Strg + Shift + R** (Mac: **Cmd + Shift + R**), weil der
Browser `index.html` gern aus dem Cache nimmt.

## 6. Multiplayer (Server) ist nicht GitHub Pages

GitHub Pages liefert nur die Webseite (statische Dateien). Räume, Serverliste ohne Code,
Kicks und Banns brauchen den Node-Server:

```bash
npm install
npm run build
NODE_ENV=production PORT=3000 npx tsx server.ts
```

Danach die Seite mit `?server=https://dein-server.example.com` öffnen, damit die Webseite
die Serverliste und die Räume dort sucht.
