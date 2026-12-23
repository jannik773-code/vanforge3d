import type { LegalContext, LegalTexts } from "./types";

const v = (c: LegalContext, s: string | undefined) => (s?.trim() ? s : c.missing);

/** German legal texts (source of truth; the English version is a translation for convenience). */
export const DE: LegalTexts = {
  tabLabels: {
    impressum: "Impressum",
    datenschutz: "Datenschutz",
    nutzung: "Nutzung & Haftung",
    lizenzen: "Lizenzen",
  },
  docs: {
    impressum: (c) => ({
      title: "Impressum",
      sections: [
        { h: "Angaben gemäß § 5 DDG", blocks: [{ address: true }] },
        {
          h: "Kontakt",
          blocks: [[`E-Mail: ${v(c, c.op.email)}`, ...(c.op.phone ? [`Telefon: ${c.op.phone}`] : [])]],
        },
        ...(c.op.vatId ? [{ h: "Umsatzsteuer-ID", blocks: [`Umsatzsteuer-Identifikationsnummer gemäß § 27a UStG: ${c.op.vatId}`] }] : []),
        {
          h: "Verbraucherstreitbeilegung",
          blocks: [
            "Wir sind nicht bereit und nicht verpflichtet, an Streitbeilegungsverfahren vor einer Verbraucherschlichtungsstelle teilzunehmen.",
          ],
        },
        {
          h: "Haftung für Inhalte und Links",
          blocks: [
            "Die Inhalte dieser Anwendung wurden mit Sorgfalt erstellt. Für Richtigkeit, Vollständigkeit und Aktualität, insbesondere von Fahrzeugmaßen, Gewichten, Preisen und Produktdaten, übernehmen wir keine Gewähr (siehe „Nutzung & Haftung“).",
            "Links zu Websites Dritter (z. B. Herstellern und Shops) führen zu Inhalten, für die allein deren Anbieter verantwortlich sind. Zum Zeitpunkt der Verlinkung waren keine Rechtsverstöße erkennbar; bei Bekanntwerden entfernen wir solche Links umgehend.",
          ],
        },
        {
          h: "Marken",
          blocks: [
            "Toyota und Proace City sind Marken der Toyota Motor Corporation. Weitere genannte Fahrzeug- und Produktnamen sind Marken ihrer jeweiligen Inhaber. VanForge ist ein unabhängiges Projekt und steht in keiner Verbindung zu diesen Unternehmen.",
          ],
        },
      ],
    }),

    datenschutz: (c) => ({
      title: "Datenschutzerklärung",
      intro: `Stand: ${c.revision}`,
      sections: [
        {
          h: "1. Kurz gesagt",
          blocks: [
            "VanForge läuft vollständig auf deinem Gerät. Es gibt kein Benutzerkonto, keine Cookies, kein Tracking, keine Analyse-Dienste und keine Werbung. Deine Projekte werden nicht an uns übertragen.",
            "Daten verlassen dein Gerät nur, (a) wenn die Website ausgeliefert wird (Hosting), (b) wenn du den optionalen KI-Berater mit deinem eigenen Google-Schlüssel nutzt oder (c) wenn du einen externen Link anklickst.",
          ],
        },
        { h: "2. Verantwortlicher", blocks: [{ address: true }, `E-Mail: ${v(c, c.op.email)}`] },
        {
          h: "3. Aufruf der Website (Hosting bei Cloudflare)",
          blocks: [
            "Die Website wird bei Cloudflare, Inc., 101 Townsend St., San Francisco, CA 94107, USA gehostet. Beim Aufruf verarbeitet Cloudflare technisch notwendige Verbindungsdaten: IP-Adresse, Datum und Uhrzeit, angeforderte Datei, übertragene Datenmenge, Browser-Kennung (User-Agent) und ggf. die zuvor besuchte Seite (Referrer). Das ist nötig, um die Seite auszuliefern und vor Missbrauch und Angriffen zu schützen.",
            "Rechtsgrundlage ist Art. 6 Abs. 1 lit. f DSGVO; unser berechtigtes Interesse ist eine sichere und schnelle Bereitstellung. Cloudflare verarbeitet die Daten als Auftragsverarbeiter (Art. 28 DSGVO). Für die Übermittlung in die USA ist Cloudflare nach dem EU-US Data Privacy Framework zertifiziert (Angemessenheitsbeschluss, Art. 45 DSGVO); zusätzlich gelten Standardvertragsklauseln. Wir selbst werten keine Zugriffsprotokolle aus und haben keine Analysefunktionen von Cloudflare aktiviert.",
            "Datenschutzhinweise von Cloudflare: https://www.cloudflare.com/privacypolicy/",
          ],
        },
        {
          h: "4. Speicherung auf deinem Gerät",
          blocks: [
            "Damit deine Arbeit nicht verloren geht, speichert VanForge Folgendes lokal im Browser-Speicher (localStorage, Cache) bzw. bei der Desktop-App im Programmdatenordner:",
            [
              "automatische Sicherung des aktuellen Projekts und Projektversionen",
              "Einstellungen wie Sprache, Ansicht, Darstellungsqualität und Bedienhinweise",
              "eigene Fahrzeuge, Vorlagen, Auszüge, Preset-Anpassungen und die Stauraum-Inventarliste",
              "falls du den KI-Berater nutzt: deinen Gemini-API-Schlüssel, das gewählte Modell und den Chatverlauf",
            ],
            "Diese Daten werden nicht an uns übertragen. Die Speicherung ist für die von dir ausdrücklich genutzten Funktionen unbedingt erforderlich (§ 25 Abs. 2 Nr. 2 TDDDG); soweit personenbezogene Daten betroffen sind, ist Rechtsgrundlage Art. 6 Abs. 1 lit. f DSGVO. Du kannst sie jederzeit löschen, indem du die Website-Daten in deinem Browser löschst bzw. die Desktop-App deinstallierst. Projektdateien, die du speicherst oder exportierst, liegen allein in deiner Hand.",
          ],
        },
        {
          h: "5. KI-Berater (Google Gemini, optional)",
          blocks: [
            "Der KI-Chat und der KI-Berater sind ausgeschaltet, solange du keinen eigenen API-Schlüssel von Google einträgst. Erst wenn du eine Nachricht sendest oder den Berater startest, sendet dein Gerät direkt an Google (generativelanguage.googleapis.com):",
            [
              "deine Nachricht und den bisherigen Chatverlauf",
              "sofern „Projekt mitsenden“ aktiv ist: eine Zusammenfassung deines Ausbaus (Fahrzeug, Möbel mit Maßen und Materialien, Gewichte, Strombedarf, Kollisionen, deine Anforderungen)",
              "deinen API-Schlüssel sowie technisch bedingt deine IP-Adresse",
            ],
            "Wir erhalten diese Daten nicht. Die Nutzung läuft über dein eigenes Google-Konto zu den Bedingungen von Google; Google ist für diese Verarbeitung selbst verantwortlich. Je nach Kontingent (kostenlos oder bezahlt) und Region kann Google Eingaben auch zur Verbesserung seiner Dienste verwenden und von Menschen prüfen lassen. Gib deshalb keine sensiblen persönlichen Daten ein.",
            "Die Übermittlung löst du freiwillig selbst aus (Art. 6 Abs. 1 lit. a DSGVO); du kannst den Schlüssel jederzeit im Chat löschen.",
            "Bedingungen: https://ai.google.dev/gemini-api/terms · Datenschutz: https://policies.google.com/privacy",
          ],
        },
        {
          h: "6. Externe Links",
          blocks: [
            "Links zu Herstellern, Shops, Google AI Studio, Textur-Quellen oder Downloads öffnen sich erst, wenn du sie anklickst, in einem neuen Fenster. Ab dann gelten die Datenschutzbestimmungen des jeweiligen Anbieters. Sollten künftig Partner- bzw. Affiliate-Links verwendet werden, sind sie als solche gekennzeichnet und diese Erklärung wird vorher ergänzt.",
          ],
        },
        {
          h: "7. Desktop-App",
          blocks: [
            "Die Desktop-App sendet keine Nutzungsstatistiken und prüft nicht selbstständig auf Updates. Sie verbindet sich nur mit dem Internet, wenn du den KI-Berater nutzt oder einen Link öffnest.",
          ],
        },
        {
          h: "8. Kontakt per E-Mail",
          blocks: [
            "Wenn du uns schreibst, verarbeiten wir deine Angaben, um deine Anfrage zu beantworten (Art. 6 Abs. 1 lit. b bzw. f DSGVO). Wir löschen sie, sobald sie dafür nicht mehr nötig sind und keine gesetzlichen Aufbewahrungspflichten bestehen.",
          ],
        },
        {
          h: "9. Deine Rechte",
          blocks: [
            "Du hast das Recht auf Auskunft (Art. 15 DSGVO), Berichtigung (Art. 16), Löschung (Art. 17), Einschränkung der Verarbeitung (Art. 18), Datenübertragbarkeit (Art. 20) und Widerspruch gegen Verarbeitungen auf Grundlage berechtigter Interessen (Art. 21). Eine Einwilligung kannst du jederzeit mit Wirkung für die Zukunft widerrufen (Art. 7 Abs. 3). Außerdem kannst du dich bei einer Datenschutz-Aufsichtsbehörde beschweren (Art. 77), insbesondere in dem Land deines Wohnorts.",
            "Eine automatisierte Entscheidungsfindung oder Profilbildung findet nicht statt.",
          ],
        },
        {
          h: "10. Änderungen",
          blocks: ["Wenn sich VanForge oder die Rechtslage ändert, passen wir diese Erklärung an. Es gilt die jeweils in der App angezeigte Fassung."],
        },
      ],
    }),

    nutzung: (c) => ({
      title: "Nutzungsbedingungen & Haftung",
      intro: `Stand: ${c.revision}`,
      sections: [
        {
          h: "1. Kostenlose Nutzung",
          blocks: [
            `VanForge ist kostenlos. © ${c.year} ${v(c, c.op.name)}. Alle Rechte vorbehalten.`,
            "Du darfst VanForge privat und beruflich nutzen und unveränderte Kopien (z. B. die Browser-Datei oder eine Ansichtsdatei) unentgeltlich weitergeben. Deine Projekte, Pläne, Exporte, Stücklisten und Bilder gehören dir; du darfst sie frei verwenden, auch kommerziell.",
            "Nicht erlaubt ist es, VanForge oder Teile davon (Programm, Fahrzeugmodelle, Vorlagen) zu verkaufen, verändert zu verbreiten, als eigenes Produkt anzubieten oder Urheber- und Lizenzhinweise zu entfernen. Gesetzlich erlaubte Handlungen (§§ 69d, 69e UrhG) bleiben unberührt.",
            "Enthaltene Open-Source-Bibliotheken stehen unter ihren eigenen Lizenzen (siehe „Lizenzen“).",
          ],
        },
        {
          h: "2. Planungshilfe, keine Fachplanung",
          blocks: [
            "VanForge ist ein Werkzeug zur Planung. Alle Ergebnisse sind Planungswerte, die du vor dem Bau selbst prüfen musst:",
            [
              "Fahrzeugmaße tragen einen Nachweisstatus; Maße mit Status GESCHÄTZT oder UNBEKANNT sowie das detaillierte Fahrzeugmodell sind Näherungen. Miss vor jedem Zuschnitt am eigenen Fahrzeug nach.",
              "Gewichte, Achslasten, Zuladung, Strombedarf, Kosten, Stücklisten und Zuschnittpläne sind Schätzungen.",
              "VanForge ersetzt keine statische Berechnung, keine Ladungssicherungs- oder Crashprüfung, keine technische Abnahme und keine fachgerechte Elektro-, Gas- oder Wasserinstallation.",
              "Ob ein Ausbau zulassungsfähig ist (z. B. als Wohnmobil), entscheidet die Prüforganisation bzw. Zulassungsbehörde, nicht die Zulassungsprüfung in der App.",
              "Vorschläge des Ausbau-Generators und des KI-Beraters können falsch oder unvollständig sein.",
            ],
          ],
        },
        {
          h: "3. Haftung",
          blocks: [
            "Da VanForge unentgeltlich überlassen wird, haften wir nur für Vorsatz und grobe Fahrlässigkeit sowie bei arglistig verschwiegenen Mängeln (§§ 521, 523, 524 BGB). Die Haftung nach dem Produkthaftungsgesetz und nach anderen zwingenden gesetzlichen Vorschriften bleibt unberührt.",
          ],
        },
        {
          h: "4. Deine Daten sichern",
          blocks: [
            "Die automatische Sicherung im Browser kann durch Löschen der Browserdaten verloren gehen. Speichere wichtige Projekte als Datei und bewahre Sicherungskopien auf.",
          ],
        },
        {
          h: "5. Recht",
          blocks: [
            "Es gilt deutsches Recht. Bist du Verbraucher, bleiben zwingende Schutzvorschriften des Staates, in dem du lebst, unberührt.",
          ],
        },
      ],
    }),

    lizenzen: () => ({
      title: "Lizenzen und Quellen",
      sections: [
        {
          h: "Eigene Inhalte",
          blocks: [
            "Programm, Fahrzeugdaten, Vorlagen und das Fahrzeugmodell des Toyota Proace City L2 (eigene Rekonstruktion aus Fotos und Messungen, keine Herstellerdaten) sind Teil von VanForge und stehen unter den Bedingungen in „Nutzung & Haftung“.",
          ],
        },
        {
          h: "Texturen und Umgebungsbilder",
          blocks: [
            [
              "Oberflächentexturen: ambientCG (https://ambientcg.com), CC0 1.0 (gemeinfrei)",
              "HDR-Umgebungsbilder: Poly Haven (https://polyhaven.com), CC0 1.0, über das Paket @pmndrs/assets",
            ],
          ],
        },
        {
          h: "Open-Source-Bibliotheken",
          blocks: [
            "VanForge baut auf Open-Source-Software auf, u. a. React, Three.js, React Three Fiber, drei, zustand, zod, jsPDF, Lucide und Tauri. Wir danken allen Beteiligten. Die vollständigen Lizenztexte folgen unten (englischer Originaltext).",
          ],
        },
      ],
    }),
  },
};
