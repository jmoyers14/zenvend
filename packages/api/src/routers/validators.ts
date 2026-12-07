import { isCalendarDate } from "@zenvend/domain";
import { z } from "zod";

/**
 * A document id, as the client sends it.
 *
 * Every id path in the schemas is an ObjectId, so a value that isn't 24-hex
 * raises a Mongoose CastError on the way to Mongo — a 500 for what is squarely
 * a bad request. Validating the shape here turns that into a 400, and closes
 * the hole where a malformed foreign key used to store silently back when these
 * paths were plain strings.
 *
 * Not for `clientRequestId` or `cardReader.deviceId`: those are client- and
 * vendor-minted, and have nothing to do with an `_id`.
 */
export const objectId = () =>
  z.string().regex(/^[0-9a-f]{24}$/i, "must be a 24-character hex id");

/** An ISO instant. `offset: true` because zod's default rejects "+00:00",
 *  which an ISO-8601 formatter may well emit. */
export const instant = () => z.string().datetime({ offset: true });

/** A calendar day, "YYYY-MM-DD", that exists. The regex is there for the OpenAPI pattern. */
export const calendarDate = () =>
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "must be YYYY-MM-DD")
    .refine(isCalendarDate, { message: "must be a real date" });
