# Fit – deine eigene Fitness-Web-App

Fit zeigt deine Daten von der Amazfit Balance 2 (Schritte, Schlaf, Ruhepuls, Puls, Kalorien), führt dein Workout-Logbuch und erstellt Trainingspläne. So kommen die Daten an:

```
Amazfit-Uhr → Zepp-App → Apple Health → Kurzbefehl (jeden Abend automatisch) → Supabase → Fit
```

Alles ist kostenlos. Die Einrichtung dauert einmalig ca. 30 Minuten.

---

## 1. Supabase einrichten (Datenbank)

1. Auf **supabase.com** kostenlos registrieren, dann **New project** anlegen. Region am besten *Frankfurt (eu-central-1)*, und ein Datenbank-Passwort vergeben (gut aufheben).
2. Links **SQL Editor → New query**. Den kompletten Inhalt von `setup.sql` einfügen und **Run** klicken.
3. Links **Authentication → Users → Add user → Create new user**. Deine E-Mail und ein Passwort eingeben und **Auto Confirm User** anhaken.
4. **Authentication → Sign In / Providers**: *Allow new users to sign up* **ausschalten**. Dann kann sich niemand anderes registrieren.
5. Zurück in den **SQL Editor**, neue Query, und das hier einfügen (E-Mail anpassen):
   ```sql
   insert into ingest_tokens (token, owner)
   select replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), id
   from auth.users where email = 'DEINE@EMAIL.de'
   returning token;
   ```
   Nach **Run** erscheint dein **Token**. Kopier ihn, du brauchst ihn für den Kurzbefehl. Behandle ihn wie ein Passwort.
6. **Project Settings → API** (bzw. *Data API*): Notier dir die **Project URL** und den **anon public key**.

## 2. App auf GitHub Pages veröffentlichen

1. Auf github.com → **New repository**, Name z. B. `fit`, **Public**, erstellen.
2. **Add file → Upload files**: alle Dateien aus diesem Ordner hineinziehen (außer `README.md` und `setup.sql`, die schaden aber auch nicht) → **Commit changes**.
3. **Settings → Pages**: *Source: Deploy from a branch*, Branch **main**, Ordner **/ (root)** → **Save**.
4. Nach 1–2 Minuten läuft die App unter
   `https://alixfischeraf-ux.github.io/fit/`

Keine Sorge, dass der Code öffentlich ist: Da stehen keine Schlüssel drin. URL und anon key gibst du erst beim ersten Start in der App ein. Deine Daten schützen Login und Row Level Security.

## 3. App installieren

- **iPhone:** Link in Safari öffnen → Teilen-Symbol → **Zum Home-Bildschirm**. Dann startet Fit wie eine normale App, ohne Browserleiste.
- **Mac:** In Safari → **Ablage → Zum Dock hinzufügen**.

Beim ersten Start Project URL + anon key eingeben, danach mit E-Mail/Passwort aus Schritt 1.3 anmelden.

## 4. Kurzbefehl auf dem iPhone (automatisches Senden)

Vorher in der **Zepp-App** die Verbindung zu **Apple Health** einschalten und alle Kategorien erlauben.

In der **Kurzbefehle-App** → **+** → neuer Kurzbefehl „Fit senden“:

1. **Aktuelles Datum** → **Datum formatieren**: *Eigenes Format* `yyyy-MM-dd`.
2. **Health-Messwerte suchen**: *Schritte*, Startdatum *ist heute* → **Statistik berechnen**: *Summe*.
3. **Health-Messwerte suchen**: *Aktive Energie*, *ist heute* → **Statistik berechnen**: *Summe*.
4. **Health-Messwerte suchen**: *Ruheherzfrequenz*, *ist heute* → **Statistik berechnen**: *Durchschnitt*.
5. **Health-Messwerte suchen**: *Herzfrequenz*, *ist heute* → **Statistik berechnen**: *Durchschnitt*.
6. **Health-Messwerte suchen**: *Schlafanalyse*, Startdatum *in den letzten 1 Tagen*, Filter *Wert ist nicht „Im Bett“* → **Details von Health-Messwerten abrufen**: *Dauer* → **Statistik berechnen**: *Summe*.
   (Ob Sekunden, Minuten oder Stunden herauskommen, ist egal, die Datenbank rechnet das um.)
7. **Inhalt von URL abrufen**:
   - URL: `https://DEIN-PROJEKT.supabase.co/rest/v1/rpc/ingest` (steht auch in der App unter *Mehr*)
   - Methode: **POST**
   - Header: `apikey` = dein anon key, `Content-Type` = `application/json`
   - Hauptteil anfordern: **JSON** mit diesen Feldern (Typ *Text*, Werte = Variablen aus den Schritten oben):

     | Schlüssel     | Wert                        |
     |---------------|-----------------------------|
     | `p_token`     | dein Token aus Schritt 1.5  |
     | `p_datum`     | Formatiertes Datum          |
     | `p_schritte`  | Statistik (Schritte)        |
     | `p_kcal`      | Statistik (Aktive Energie)  |
     | `p_ruhepuls`  | Statistik (Ruheherzfrequenz)|
     | `p_puls`      | Statistik (Herzfrequenz)    |
     | `p_schlaf`    | Statistik (Schlaf)          |

8. Einmal von Hand ausführen. Die Antwort sollte `"ok 2026-…"` sein. Danach in Fit auf Aktualisieren tippen.

**Automatisch jeden Abend:** Kurzbefehle → **Automation → +** → *Tageszeit* (z. B. 22:00, täglich) → *Sofort ausführen* → Kurzbefehl „Fit senden“ wählen.

Optional kannst du auch Workouts mitschicken: `p_workout` (z. B. „Krafttraining“), `p_workout_min`, `p_workout_kcal`.

---

## Wenn etwas hakt

| Problem | Lösung |
|---|---|
| Kurzbefehl meldet „Ungültiger Schlüssel“ | Token in `p_token` prüfen (ohne Leerzeichen). |
| Kurzbefehl meldet 401 / „No API key“ | Header `apikey` fehlt oder ist falsch. |
| Ein Wert bleibt leer | In Apple Health nachsehen, ob die Zepp-App diese Kategorie überhaupt schreibt. |
| App zeigt alte Version nach einem Update | In `sw.js` die `VERSION` erhöhen (z. B. `fit-v2`) und App neu öffnen. |
| Login klappt nicht | Benutzer in Supabase mit *Auto Confirm* angelegt? |

Hinweis: Supabase pausiert kostenlose Projekte nach etwa einer Woche ohne Aktivität. Da dein Kurzbefehl jeden Tag sendet, passiert das nicht.

## Dateien

| Datei | Wofür |
|---|---|
| `index.html` | Aufbau der App (Bildschirme, Tab-Leiste) |
| `style.css` | Apple-Look, Hell/Dunkel-Modus |
| `app.js` | Logik: Login, Daten laden, Diagramme, Workouts, Plan-Generator |
| `sw.js` | Offline-Fähigkeit |
| `manifest.webmanifest`, `icon-*` | Damit sie sich wie eine App installieren lässt |
| `setup.sql` | Datenbank-Tabellen, Zugriffsschutz und Eingang für den Kurzbefehl |
