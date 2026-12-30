/** Pedido que a regra de negocio recusa: a frase que a pessoa le e o status da resposta. */
export class Recusa extends Error {
  constructor(
    message: string,
    readonly status: 400 | 403 | 404 | 409 = 400,
  ) {
    super(message)
  }
}
