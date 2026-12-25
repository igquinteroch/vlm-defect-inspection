import type { T } from "./preferences";

/**
 * Spanish for the descriptions of the default defect catalog. The originals are part of the frozen
 * prompt, so Claude always reads the English ones. A description edited in Settings has no
 * translation and is shown as it is.
 */
const SPANISH: Record<string, string> = {
  "a header pin still in place but bent, crossed or out of line":
    "un pin del conector en su lugar, pero doblado, cruzado o desalineado",
  "an LED or header pin bent away from its normal position":
    "un LED o un pin del conector doblado fuera de su posición normal",
  "excess or spilled solder: blobs, splashes or bridges between pins or components":
    "soldadura de más o derramada: gotas, salpicaduras o puentes entre pines o componentes",
  "scratch marks on the board surface, usually light blue or white lines":
    "rayones en la superficie de la placa, casi siempre líneas azul claro o blancas",
  "a part absent from its place: a transducer, its mesh cover, the crystal or a pin":
    "falta una pieza en su lugar: un transductor, su malla, el cristal o un pin",
  "a component absent, leaving bare pads, or header pins cut or broken off":
    "falta un componente y se ven los pads vacíos, o hay pines cortados o rotos",
  "an LED, header pin or small component absent, leaving bare pads":
    "falta un LED, un pin o un componente pequeño y se ven los pads vacíos",
  "a component absent from its place, leaving bare pads":
    "falta un componente en su lugar y se ven los pads vacíos",
  "a charred or blackened component or board area":
    "un componente o una zona de la placa carbonizada o ennegrecida",
  "a deformed, dented, torn or broken part, often the metal USB connector":
    "una pieza deformada, abollada, rasgada o rota, a menudo el conector USB metálico",
  "a foreign object, or a part or material that does not belong on the board":
    "un objeto extraño, o una pieza o material que no pertenece a la placa",
  "a component mounted in the wrong position or shifted off its pads":
    "un componente montado en la posición equivocada o corrido de sus pads",
  "stains, rust-like spots or residue, often on the metal USB connector":
    "manchas, puntos como de óxido o residuos, a menudo en el conector USB metálico",
};

export const catalogText = (description: string, t: T) =>
  t(description, SPANISH[description] ?? description);
