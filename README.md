# Scanner

Ganz einfacher Dokumentscanner im Browser. Kamera aufs Blatt halten, die App erkennt die Seite, löst selbst aus und macht daraus einen sauberen „Druckerscan“. Am Ende als PDF oder als Bilder in die Fotos speichern.

Alles läuft auf dem Gerät, es werden keine Bilder hochgeladen.

Auf dem iPhone: Adresse in Safari öffnen → Teilen → „Zum Home-Bildschirm“.

## Verwendete Bausteine
- [OpenCV.js](https://opencv.org/) (Apache 2.0) – Kanten- und Konturerkennung
- [scanic](https://github.com/marquaye/scanic) / scanic-ml mit DocCornerNet (MIT) – trainierte Erkennung der Blattecken, läuft im Browser
- [jsPDF](https://github.com/parallax/jsPDF) (MIT) – PDF-Erstellung
