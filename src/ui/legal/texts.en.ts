import type { LegalContext, LegalTexts } from "./types";

const v = (c: LegalContext, s: string | undefined) => (s?.trim() ? s : c.missing);

const GERMAN_PREVAILS = "This is a convenience translation; the German version is legally binding.";

/** English translation of the German legal texts in texts.de.ts. Keep both in step. */
export const EN: LegalTexts = {
  tabLabels: {
    impressum: "Legal notice",
    datenschutz: "Privacy",
    nutzung: "Terms & liability",
    lizenzen: "Licenses",
  },
  docs: {
    impressum: (c) => ({
      title: "Legal notice (Impressum)",
      intro: GERMAN_PREVAILS,
      sections: [
        { h: "Information pursuant to § 5 DDG (German Digital Services Act)", blocks: [{ address: true }] },
        {
          h: "Contact",
          blocks: [[`E-mail: ${v(c, c.op.email)}`, ...(c.op.phone ? [`Phone: ${c.op.phone}`] : [])]],
        },
        ...(c.op.vatId ? [{ h: "VAT ID", blocks: [`VAT identification number pursuant to § 27a UStG: ${c.op.vatId}`] }] : []),
        {
          h: "Consumer dispute resolution",
          blocks: ["We are neither willing nor obliged to take part in dispute resolution proceedings before a consumer arbitration board."],
        },
        {
          h: "Liability for content and links",
          blocks: [
            "The content of this application was created with care. We give no guarantee that it is correct, complete or up to date, in particular vehicle dimensions, weights, prices and product data (see \"Terms & liability\").",
            "Links to third-party websites (e.g. manufacturers and shops) lead to content for which only their providers are responsible. No infringements were apparent when the links were set; we remove such links as soon as we learn of one.",
          ],
        },
        {
          h: "Trademarks",
          blocks: [
            "Toyota and Proace City are trademarks of Toyota Motor Corporation. Other vehicle and product names are trademarks of their respective owners. VanForge is an independent project and not affiliated with these companies.",
          ],
        },
      ],
    }),

    datenschutz: (c) => ({
      title: "Privacy policy",
      intro: `As of ${c.revision}. ${GERMAN_PREVAILS}`,
      sections: [
        {
          h: "1. In short",
          blocks: [
            "VanForge runs entirely on your device. There is no user account, no cookies, no tracking, no analytics and no advertising. Your projects are not transferred to us.",
            "Data only leaves your device (a) when the website is delivered (hosting), (b) when you use the optional AI advisor with your own Google key, or (c) when you click an external link.",
          ],
        },
        { h: "2. Controller", blocks: [{ address: true }, `E-mail: ${v(c, c.op.email)}`] },
        {
          h: "3. Visiting the website (hosted by Cloudflare)",
          blocks: [
            "The website is hosted by Cloudflare, Inc., 101 Townsend St., San Francisco, CA 94107, USA. When you open it, Cloudflare processes technically necessary connection data: IP address, date and time, requested file, amount of data, browser identifier (user agent) and possibly the previously visited page (referrer). This is needed to deliver the site and to protect it against abuse and attacks.",
            "The legal basis is Art. 6(1)(f) GDPR; our legitimate interest is secure and fast delivery. Cloudflare processes the data on our behalf (Art. 28 GDPR). For transfers to the USA, Cloudflare is certified under the EU-US Data Privacy Framework (adequacy decision, Art. 45 GDPR); standard contractual clauses apply in addition. We do not analyse access logs ourselves and have not enabled any Cloudflare analytics.",
            "Cloudflare privacy policy: https://www.cloudflare.com/privacypolicy/",
          ],
        },
        {
          h: "4. Storage on your device",
          blocks: [
            "So that your work is not lost, VanForge stores the following locally in browser storage (localStorage, cache) or, in the desktop app, in its application data folder:",
            [
              "automatic backup of the current project and project versions",
              "settings such as language, view, render quality and usage hints",
              "your own vehicles, templates, drawers, preset changes and the storage inventory list",
              "if you use the AI advisor: your Gemini API key, the chosen model and the chat history",
            ],
            "This data is not transferred to us. Storing it is strictly necessary for the features you explicitly use (§ 25(2) no. 2 TDDDG); where personal data is involved, the legal basis is Art. 6(1)(f) GDPR. You can delete it at any time by clearing the site data in your browser or uninstalling the desktop app. Project files you save or export are entirely in your hands.",
          ],
        },
        {
          h: "5. AI advisor (Google Gemini, optional)",
          blocks: [
            "The AI chat and advisor stay off until you enter your own API key from Google. Only when you send a message or start the advisor does your device send directly to Google (generativelanguage.googleapis.com):",
            [
              "your message and the chat history so far",
              "if \"send project\" is on: a summary of your build (vehicle, furniture with dimensions and materials, weights, power demand, collisions, your requirements)",
              "your API key and, for technical reasons, your IP address",
            ],
            "We do not receive this data. You use the service through your own Google account under Google's terms; Google is itself responsible for this processing. Depending on the quota (free or paid) and region, Google may also use input to improve its services and have it reviewed by humans. So do not enter sensitive personal data.",
            "You trigger the transfer voluntarily yourself (Art. 6(1)(a) GDPR); you can delete the key in the chat at any time.",
            "Terms: https://ai.google.dev/gemini-api/terms · Privacy: https://policies.google.com/privacy",
          ],
        },
        {
          h: "6. External links",
          blocks: [
            "Links to manufacturers, shops, Google AI Studio, texture sources or downloads only open, in a new window, when you click them. From then on the privacy policy of that provider applies. Should partner or affiliate links be used in future, they will be labelled as such and this policy will be updated first.",
          ],
        },
        {
          h: "7. Desktop app",
          blocks: [
            "The desktop app sends no usage statistics and does not check for updates by itself. It only connects to the internet when you use the AI advisor or open a link.",
          ],
        },
        {
          h: "8. Contact by e-mail",
          blocks: [
            "If you write to us, we process your details to answer your request (Art. 6(1)(b) or (f) GDPR). We delete them once they are no longer needed for that and no statutory retention period applies.",
          ],
        },
        {
          h: "9. Your rights",
          blocks: [
            "You have the right of access (Art. 15 GDPR), rectification (Art. 16), erasure (Art. 17), restriction of processing (Art. 18), data portability (Art. 20) and to object to processing based on legitimate interests (Art. 21). You can withdraw consent at any time with effect for the future (Art. 7(3)). You can also lodge a complaint with a data protection supervisory authority (Art. 77), in particular in the country where you live.",
            "There is no automated decision-making or profiling.",
          ],
        },
        {
          h: "10. Changes",
          blocks: ["If VanForge or the law changes, we update this policy. The version shown in the app applies."],
        },
      ],
    }),

    nutzung: (c) => ({
      title: "Terms of use & liability",
      intro: `As of ${c.revision}. ${GERMAN_PREVAILS}`,
      sections: [
        {
          h: "1. Free use",
          blocks: [
            `VanForge is free. © ${c.year} ${v(c, c.op.name)}. All rights reserved.`,
            "You may use VanForge privately and professionally and pass on unmodified copies (e.g. the browser file or a viewer file) free of charge. Your projects, plans, exports, parts lists and images belong to you; you may use them freely, including commercially.",
            "You may not sell VanForge or parts of it (program, vehicle models, templates), distribute modified versions, offer it as your own product or remove copyright and license notices. Acts permitted by law (§§ 69d, 69e UrhG) remain unaffected.",
            "Included open-source libraries are subject to their own licenses (see \"Licenses\").",
          ],
        },
        {
          h: "2. A planning aid, not professional engineering",
          blocks: [
            "VanForge is a planning tool. All results are planning values that you must check yourself before building:",
            [
              "Vehicle dimensions carry an evidence status; dimensions marked ESTIMATED or UNKNOWN and the detailed vehicle model are approximations. Measure your own vehicle before every cut.",
              "Weights, axle loads, payload, power demand, costs, parts lists and cut plans are estimates.",
              "VanForge does not replace a structural calculation, load securing or crash testing, a technical inspection, or professional electrical, gas or water installation.",
              "Whether a conversion can be registered (e.g. as a motorhome) is decided by the testing organisation or registration authority, not by the registration check in the app.",
              "Suggestions from the build generator and the AI advisor can be wrong or incomplete.",
            ],
          ],
        },
        {
          h: "3. Liability",
          blocks: [
            "As VanForge is provided free of charge, we are only liable for intent and gross negligence and for fraudulently concealed defects (§§ 521, 523, 524 BGB). Liability under the German Product Liability Act and other mandatory statutory provisions remains unaffected.",
          ],
        },
        {
          h: "4. Back up your data",
          blocks: ["The automatic backup in the browser can be lost when browser data is cleared. Save important projects as files and keep backup copies."],
        },
        {
          h: "5. Governing law",
          blocks: ["German law applies. If you are a consumer, mandatory consumer protection provisions of the country you live in remain unaffected."],
        },
      ],
    }),

    lizenzen: () => ({
      title: "Licenses and sources",
      sections: [
        {
          h: "Own content",
          blocks: [
            "The program, vehicle data, templates and the Toyota Proace City L2 vehicle model (own reconstruction from photos and measurements, no manufacturer data) are part of VanForge and subject to the terms under \"Terms & liability\".",
          ],
        },
        {
          h: "Textures and environment images",
          blocks: [
            [
              "Surface textures: ambientCG (https://ambientcg.com), CC0 1.0 (public domain)",
              "HDR environment images: Poly Haven (https://polyhaven.com), CC0 1.0, via the package @pmndrs/assets",
            ],
          ],
        },
        {
          h: "Open-source libraries",
          blocks: [
            "VanForge is built on open-source software, including React, Three.js, React Three Fiber, drei, zustand, zod, jsPDF, Lucide and Tauri. Thanks to everyone involved. The full license texts follow below.",
          ],
        },
      ],
    }),
  },
};
