# Housing4All: SMS terms (draft for thehousing4all.com/terms)

**Status:** draft, not published. thehousing4all.com is a separate project, so whoever manages that site pastes the text below into a new section of `/terms`. Fill in the `[brackets]`, and have Sam (or his attorney) approve it first. This is a template, not legal advice.

**Why this is needed:** Housing4All's texting registration (Twilio brand + campaign, ACCOUNTS.md open item 6) is reviewed by the phone carriers. The reviewers check that the website publishes SMS terms with the items below, and that the privacy policy says mobile numbers aren't shared for marketing. Submit the campaign only after this page is live, or the $15 vetting fee can be lost to a rejection.

**Matches the app:**

- The booking page's opt-in sentence (`src/features/h4a/booking/i18n.ts`).
- The opt-out, opt-in and help keywords the app honors (`src/features/outreach/compliance.ts`).
- The app never sends automated marketing blasts. Texts are one-to-one, and only to people who gave consent (CLAUDE.md rule 4).

**Fill in before publishing:**

| Placeholder        | What goes there                                                                                                                      |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| `[TEXTING NUMBER]` | The Housing4All texting number, once chosen (e.g. the new 619 number). If it isn't chosen yet, delete the sentence that contains it. |
| `[SUPPORT EMAIL]`  | An email address Sam's office reads                                                                                                  |
| `[EFFECTIVE DATE]` | The date the section goes live                                                                                                       |

---

## Text Messaging (SMS) Terms

**Effective [EFFECTIVE DATE]**

**1. Program.** Housing4All Premier Solutions ("Housing4All", "we") sends text messages about real estate inquiries. These include replies to your questions, appointment scheduling, confirmations and reminders, and follow-ups about properties you asked us about. Messages come from [TEXTING NUMBER].

**2. Consent.** You receive our texts only if you agreed to them. For example, you ticked the text-message box when booking a call on our website, or you texted us first. Consent is not a condition of buying any property or service, or of booking a call. You can still reach us by phone at (619) 843-1663 or by email.

**3. Message frequency.** Message frequency varies with your inquiry. We don't send automated marketing blasts.

**4. Costs.** Message and data rates may apply, depending on your mobile plan. Housing4All does not charge for text messages.

**5. Opting out.** Reply **STOP** to any message to stop receiving texts. You can also reply STOPALL, UNSUBSCRIBE, CANCEL, END, QUIT, or, in Spanish, ALTO, PARA, PARAR, DETENER, CANCELAR or BAJA. You will get one final message confirming that you have opted out, and no further texts after that. To opt back in, reply **START** (or INICIAR).

**6. Help.** Reply **HELP** (or AYUDA) for help, or contact us at (619) 843-1663, [SUPPORT EMAIL], or 3683 University Ave, San Diego, CA 92104.

**7. Carriers.** Mobile carriers are not liable for delayed or undelivered messages.

**8. Privacy.** We use your mobile number only to send the messages described above. **We do not sell, rent or share your mobile number or text-messaging consent with third parties or affiliates for their marketing purposes.** For how we handle personal information, see our Privacy Policy at https://thehousing4all.com/privacy.

**9. Changes.** We may update these terms and will post the new version on this page with its effective date.

---

## Términos de mensajes de texto (SMS)

**Vigente desde [EFFECTIVE DATE]**

**1. Programa.** Housing4All Premier Solutions ("Housing4All", "nosotros") envía mensajes de texto sobre consultas de bienes raíces. Estos incluyen respuestas a sus preguntas, programación de citas, confirmaciones y recordatorios, y seguimiento sobre las propiedades que nos consultó. Los mensajes se envían desde [TEXTING NUMBER].

**2. Consentimiento.** Usted recibe nuestros mensajes solo si aceptó recibirlos. Por ejemplo, marcó la casilla de mensajes de texto al reservar una llamada en nuestro sitio web, o nos escribió primero. El consentimiento no es una condición para comprar ninguna propiedad o servicio, ni para reservar una llamada. Puede comunicarse con nosotros por teléfono al (619) 843-1663 o por correo electrónico.

**3. Frecuencia.** La frecuencia de los mensajes varía según su consulta. No enviamos mensajes de marketing masivos automatizados.

**4. Costos.** Pueden aplicarse tarifas de mensajes y datos, según su plan móvil. Housing4All no cobra por los mensajes de texto.

**5. Cancelar.** Responda **ALTO** o **STOP** a cualquier mensaje para dejar de recibir mensajes de texto. También funcionan PARA, PARAR, DETENER, CANCELAR y BAJA. Recibirá un último mensaje que confirma la cancelación, y no recibirá más mensajes después de ese. Para volver a recibirlos, responda **INICIAR** (o START).

**6. Ayuda.** Responda **AYUDA** (o HELP) para obtener ayuda, o comuníquese con nosotros al (619) 843-1663, [SUPPORT EMAIL], o en 3683 University Ave, San Diego, CA 92104.

**7. Operadores.** Los operadores de telefonía móvil no son responsables de mensajes retrasados o no entregados.

**8. Privacidad.** Usamos su número móvil solo para enviar los mensajes descritos arriba. **No vendemos, alquilamos ni compartimos su número móvil ni su consentimiento para mensajes de texto con terceros ni afiliados para sus fines de marketing.** Para saber cómo tratamos la información personal, consulte nuestra Política de Privacidad en https://thehousing4all.com/privacy.

**9. Cambios.** Podemos actualizar estos términos y publicaremos la nueva versión en esta página con su fecha de vigencia.

---

## After it's published

1. Check that https://thehousing4all.com/privacy says, in its own words, the bold sentence in section 8. Carriers look for it there too. Its section 3 already covers calls and texts.
2. In the app, open Housing4All → Calendar → **Booking page settings**. Set **Privacy policy link** to `https://thehousing4all.com/privacy` and **SMS terms link** to the `/terms` section's link. This turns on the booking page's text opt-in box (ADR-050).
3. Then the Twilio brand and campaign for Housing4All can be submitted. It needs Sam's legal name, EIN and address, and costs about $4.50 for the brand, $15 for vetting, and a monthly campaign fee. Use the opt-in sentence from the booking page as the campaign's sample consent.
