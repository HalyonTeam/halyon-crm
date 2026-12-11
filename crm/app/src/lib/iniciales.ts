/**
 * A6 (04/10): las iniciales de un nombre, para los avatares. Solo cuentan las
 * palabras que empiezan con letra: "Rubén Gatti (ejemplo)" da "RG",
 * "Laura (Óptica Visión)" da "LV" y un teléfono no da números. Sin ninguna
 * letra devuelve "" (el avatar muestra el ícono de persona o del canal).
 */
export function iniciales(nombre: string | null | undefined): string {
  const palabras = (nombre || '')
    .trim()
    .split(/\s+/)
    // Lo que no empieza con letra se saltea entero: "(ejemplo)", "+54", "#3"
    .filter((p) => /^\p{L}/u.test(p));
  if (!palabras.length) return '';
  const primera = palabras[0]!.charAt(0);
  const ultima = palabras.length > 1 ? palabras[palabras.length - 1]!.charAt(0) : '';
  return (primera + ultima).toLocaleUpperCase('es-AR');
}
