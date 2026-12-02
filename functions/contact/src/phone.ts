export const MENSAGEM_TELEFONE_INVALIDO =
  'Informe um telefone com DDD. Ex.: (35) 99999-9999.';

const DDDS = new Set([
  '11', '12', '13', '14', '15', '16', '17', '18', '19',
  '21', '22', '24', '27', '28',
  '31', '32', '33', '34', '35', '37', '38',
  '41', '42', '43', '44', '45', '46', '47', '48', '49',
  '51', '53', '54', '55',
  '61', '62', '63', '64', '65', '66', '67', '68', '69',
  '71', '73', '74', '75', '77', '79',
  '81', '82', '83', '84', '85', '86', '87', '88', '89',
  '91', '92', '93', '94', '95', '96', '97', '98', '99',
]);

/** Celular (DDD + 9 dígitos) ou fixo (DDD + 8). Aceita máscara e prefixo +55. Vazio não é válido. */
export function telefoneBrasileiroValido(valor: string): boolean {
  const texto = valor.trim();
  if (!/^\+?[\d\s().-]+$/.test(texto)) return false;

  let digitos = texto.replace(/\D/g, '');
  if (digitos.length === 12 || digitos.length === 13) {
    if (!digitos.startsWith('55')) return false;
    digitos = digitos.slice(2);
  }

  if (digitos.length !== 10 && digitos.length !== 11) return false;

  const ddd = digitos.slice(0, 2);
  const numero = digitos.slice(2);
  if (!DDDS.has(ddd)) return false;
  if (numero.length === 9) return numero.startsWith('9');
  return /^[2-5]/.test(numero);
}
