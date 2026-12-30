/**
 * O travessao esta proibido no texto visivel, e parte do dado do banco veio com ele
 * (titulos de semana da integracao, do plano PGQ). Trocar o dado e migracao em producao;
 * ate la, quem mostra troca. Vira dois-pontos, que e o que o travessao fazia ali.
 */
export function semTravessao(texto: string): string {
  return texto.replace(/\s*[—–]\s*/g, ': ')
}

/**
 * Primeira e ultima palavra do nome. Nome de uma palavra so vira as duas primeiras letras.
 *
 * So palavra que comeca por letra conta. O nome da Livia no seed e "Livia (Admin)", e sem
 * este filtro o avatar dela sairia "L(".
 */
export function iniciaisDe(nome: string): string {
  const palavras = nome.trim().split(/\s+/).filter((p) => /^\p{L}/u.test(p))
  const primeira = palavras[0]
  const ultima = palavras[palavras.length - 1]
  if (primeira === undefined || ultima === undefined) return '·'
  if (palavras.length === 1) return primeira.slice(0, 2).toUpperCase()
  return `${primeira[0] ?? ''}${ultima[0] ?? ''}`.toUpperCase()
}

const OUTRA_ORIGEM = /^https?:\/\//

/**
 * Para onde um link de documento aponta e se a previa pode embuti-lo.
 *
 * Sem a barra na frente o navegador resolve o caminho a partir da rota atual da SPA. E a rota
 * `/docs/*` so serve `.pdf` e `.svg`: num iframe com 404 o esqueleto giraria para sempre.
 */
export function alvoDoLink(link: string): { readonly tipo: 'pdf' | 'link'; readonly endereco: string } {
  if (OUTRA_ORIGEM.test(link)) return { tipo: 'link', endereco: link }
  const endereco = link.startsWith('/') ? link : `/${link}`
  return { tipo: endereco.toLowerCase().endsWith('.pdf') ? 'pdf' : 'link', endereco }
}
