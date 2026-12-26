import { MODEL_NAMES } from "./format";
import { caught, type Mode, result, results } from "./results";
import type { T } from "./preferences";

export type Term =
  | "vlm"
  | "pcb"
  | "heatmap"
  | "patchcore"
  | "recall"
  | "falseAlarm"
  | "threshold"
  | "uncertain"
  | "cost"
  | Mode; // the four approaches of the evaluation

const AI = MODEL_NAMES[results.models.main] ?? results.models.main;
const chosen = result("vlm_fewshot");

/** Every technical term a visitor meets, in one sentence for somebody who has never seen it. */
export const glossary = (t: T): Record<Term, { name: string; text: string }> => ({
  vlm: {
    name: "VLM",
    text: t(
      "Vision-language model: an AI that looks at an image and describes in words what it sees.",
      "Modelo de visión y lenguaje: una IA que mira una imagen y describe en palabras lo que ve.",
    ),
  },
  pcb: {
    name: "PCB",
    text: t(
      "Printed circuit board: the green or blue card inside any electronic device. PCB1 to PCB4 are the four models of board in this demo.",
      "Placa de circuito impreso: la tarjeta verde o azul que hay dentro de cualquier aparato electrónico. PCB1 a PCB4 son los cuatro modelos de placa de esta demo.",
    ),
  },
  heatmap: {
    name: t("Heatmap", "Mapa de calor"),
    text: t(
      "Colours over the photo that show where the board looks different from good ones. Red is very different, yellow a little.",
      "Colores sobre la foto que muestran dónde la placa se ve distinta de las buenas. Rojo es muy distinta; amarillo, un poco.",
    ),
  },
  patchcore: {
    name: "PatchCore",
    text: t(
      "A program that has only seen photos of good boards and points out whatever looks different. It draws the heatmap, but cannot say what the problem is.",
      "Un programa que solo ha visto fotos de placas buenas y señala lo que se ve distinto. Dibuja el mapa de calor, pero no sabe decir cuál es el problema.",
    ),
  },
  recall: {
    name: "Recall",
    text: t(
      `Of all the boards that really have a defect, how many the system caught. Here, ${caught(chosen)} of ${results.defective}.`,
      `De todas las placas que sí tienen un defecto, cuántas detectó el sistema. Aquí, ${caught(chosen)} de ${results.defective}.`,
    ),
  },
  falseAlarm: {
    name: t("False alarm", "Falsa alarma"),
    text: t(
      "A good board that the system marks as defective by mistake. It costs a person's time, but no bad board gets out.",
      "Una placa buena que el sistema marca con defecto por error. Le cuesta tiempo a una persona, pero no deja salir una placa mala.",
    ),
  },
  threshold: {
    name: t("Threshold", "Umbral"),
    text: t(
      "How different from a good board a photo has to look before the system gets suspicious. Lower catches more defects and raises more false alarms.",
      "Qué tan distinta de una placa buena debe verse una foto para que el sistema sospeche. Si es más bajo, detecta más defectos y da más falsas alarmas.",
    ),
  },
  uncertain: {
    name: t("Uncertain", "Dudoso"),
    text: t(
      "The AI saw something but could not decide. A person looks at the board, as with a defect.",
      "La IA vio algo, pero no pudo decidir. Una persona revisa la placa, igual que si tuviera un defecto.",
    ),
  },
  cost: {
    name: t("Cost per board", "Costo por placa"),
    text: t(
      "What the AI provider charges, in US dollars, for looking at one photo. It does not include the operator's time.",
      "Lo que cobra el proveedor de la IA, en dólares, por mirar una foto. No incluye el tiempo del operador.",
    ),
  },
  vlm_only: {
    name: t("AI alone", "Solo la IA"),
    text: t(
      `The AI is ${AI}, a vision-language model: it looks at an image and describes in words what it sees. In the code, vlm_only.`,
      `La IA es ${AI}, un modelo de visión y lenguaje: mira una imagen y describe en palabras lo que ve. En el código, vlm_only.`,
    ),
  },
  vlm_fewshot: {
    name: t("AI with examples of good boards", "IA con ejemplos de placas buenas"),
    text: t(
      `The AI is ${AI}, a vision-language model. Showing it examples is called “few-shot”. In the code, vlm_fewshot.`,
      `La IA es ${AI}, un modelo de visión y lenguaje. Mostrarle ejemplos se llama “few-shot”. En el código, vlm_fewshot.`,
    ),
  },
  patchcore_only: {
    name: t("Anomaly detector alone", "Solo el detector de anomalías"),
    text: t(
      "The detector is PatchCore, which has only seen photos of good boards. It cannot say what the problem is. In the code, patchcore_only.",
      "El detector es PatchCore, que solo ha visto fotos de placas buenas. No sabe decir cuál es el problema. En el código, patchcore_only.",
    ),
  },
  hybrid: {
    name: t("Detector first, then AI", "Primero el detector, luego la IA"),
    text: t(
      `PatchCore filters the boards, and ${AI} looks at those that it does not pass. In the code, hybrid.`,
      `PatchCore filtra las placas y ${AI} mira las que no aprueba. En el código, hybrid.`,
    ),
  },
});
