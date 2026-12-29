/** A problem with a message that is ready to show to the user. */
export class ShownError extends Error {}

export type Trouble = "auth" | "credit" | "busy" | "declined" | "failed" | "offline";
/** Something an online service answered, sorted by what can be done about it. */
export class ServiceError extends ShownError {
  constructor(public kind: Trouble, message: string, /** The request may have been charged although no answer came back. */ public unsure = false) { super(message); }
}
