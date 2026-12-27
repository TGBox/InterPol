# InterPol

Desktop-App für Windows, die aus Einzelbildern GIFs und Videos erstellt und auf Wunsch Zwischenframes berechnet.

## Funktionen

- Bilder (PNG, JPG, WebP, BMP) per Dialog oder Drag & Drop laden, umsortieren und als Vorschau abspielen
- Export als GIF, MP4 (H.264), WebM (VP9) oder PNG-Bilderserie
- 1 bis 15 Zwischenframes je Bildpaar, per KI (RIFE), Bewegungsberechnung oder Überblendung
- Vorschau der Zwischenframes in der App, ohne eine Datei zu speichern
- Übergang vom letzten zurück zum ersten Bild für Endlosschleifen

Der KI-Modus nutzt [RIFE](https://github.com/nihui/rife-ncnn-vulkan) auf der Grafikkarte und eignet sich am besten für Fotos und Kamerabewegungen. Die Bewegungsberechnung nutzt den FFmpeg-Filter `minterpolate` und ist oft besser bei Grafiken. Bei großen Sprüngen zwischen zwei Bildern können beide Schlieren erzeugen.

## Voraussetzungen

- Node.js >= 22.12
- FFmpeg im `PATH` (oder die Umgebungsvariable `FFMPEG_PATH` mit dem Pfad zur `ffmpeg.exe`)
- Für den KI-Modus: Windows und eine Grafikkarte mit Vulkan-Unterstützung
- Rund 1 GB freier Speicherplatz für die Electron-Laufzeit, die beim ersten Start geladen wird

## Setup & Ausführung

```bash
npm install
npm run setup:rife # Einmalig: KI-Modell laden (412 MB, optional)
npm start          # Prüfen, bauen und App starten
npm run dev        # Ohne Typprüfung bauen und starten
npm test           # Tests ausführen (Render-Tests benötigen FFmpeg)
```

## Aufbau

- `src/core`: Rendern mit FFmpeg, unabhängig von Electron
- `src/main`: Electron-Hauptprozess und Preload-Skript
- `src/renderer`: Oberfläche
- `src/shared`: gemeinsame Typen und Zeitberechnung
