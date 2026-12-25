import type { T } from "./preferences";

/**
 * The messages somebody can meet while using the site, from the API and from this code. The API
 * only speaks English: one that is not here is shown as it comes.
 */
const SPANISH: [RegExp, string][] = [
  [/^(.+): not a JPEG or PNG photo$/, "$1: no es una foto JPEG o PNG"],
  [/^(.+): larger than 10 MB$/, "$1: pesa más de 10 MB"],
  [
    /^(\d+) left out: a batch has (\d+) boards at most$/,
    "$1 se quedaron fuera: un lote tiene $2 placas como máximo",
  ],
  [/^Choose Defect or OK first\.$/, "Primero elige Defecto o Está bien."],
  [/^The live system did not respond\.$/, "El sistema en vivo no respondió."],
  [/^The live system returned an error\.$/, "El sistema en vivo respondió con un error."],
  [
    /^The live system is not responding\. The stored results still work\.$/,
    "El sistema en vivo no responde. Los resultados guardados siguen funcionando.",
  ],
  [
    /^You have used today's (\d+) live inspections\..*/,
    "Ya usaste tus $1 inspecciones en vivo de hoy. Vuelve mañana o sigue explorando los datos de demostración.",
  ],
  [
    /^The live inspections shared by all visitors are used up for today\..*/,
    "Se acabaron por hoy las inspecciones en vivo que comparten todos los visitantes. Vuelve mañana o sigue explorando los datos de demostración.",
  ],
  [
    /^The analysis service is not available right now\. The demo data still works\.$/,
    "El servicio de análisis no está disponible en este momento. Los datos de demostración siguen funcionando.",
  ],
  [/^The administration token is not correct\.$/, "El token de administración no es correcto."],
  [/^Image larger than 10 MB\.$/, "La imagen pesa más de 10 MB."],
  [
    /^The file is not a readable JPEG or PNG image\.$/,
    "El archivo no es una imagen JPEG o PNG que se pueda leer.",
  ],
  [/^The photo has more than (\d+) megapixels\.$/, "La foto tiene más de $1 megapíxeles."],
  [/^The sample photo could not be loaded\.$/, "No se pudo cargar la foto de muestra."],
  [/^This board already has a decision\.$/, "Esta placa ya tiene una decisión."],
  [/^This board is not in the demo data\.$/, "Esta placa no está en los datos de demostración."],
  [
    /^This product line is not in the demo data\.$/,
    "Esta línea no está en los datos de demostración.",
  ],
  [/^The file could not be downloaded\.$/, "No se pudo descargar el archivo."],
  [
    /^Your browser does not allow this site to store the decision\.$/,
    "Tu navegador no permite que este sitio guarde la decisión.",
  ],
  [/^Inspection '(.+)' does not exist\.$/, "La inspección '$1' no existe."],
  [/^Product line '(.+)' is not active\.$/, "La línea '$1' no está activa."],
  [
    /^Product line '(.+)' uses vlm_fewshot and has no reference images\..*/,
    "La línea '$1' usa vlm_fewshot y no tiene fotos de referencia. Agrega al menos una foto de una placa buena.",
  ],
];

export function errorText(message: string, t: T): string {
  const found = SPANISH.find(([pattern]) => pattern.test(message));
  return found ? t(message, message.replace(found[0], found[1])) : message;
}
