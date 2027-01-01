export interface Email {
  /** `Name <address>`. */
  from: string;
  to: string;
  subject: string;
  text: string;
  /** Sending the same key again within a day delivers nothing more. */
  idempotencyKey: string;
}

/** The email can never be sent as it is, for example because its address is invalid. */
export class EmailRejectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EmailRejectedError";
  }
}

/**
 * Port for sending one email. Throws `EmailRejectedError` when trying again
 * can't help, and any other error when it might.
 */
export interface EmailSender {
  send(email: Email): Promise<void>;
}
