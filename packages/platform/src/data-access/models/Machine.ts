import { Schema, model } from "mongoose";

/**
 * A physical vending machine. `locationId` is where it sits NOW — each visit
 * records its own locationId, so moving a machine doesn't rewrite history.
 * `tagCode` is what the QR/NFC sticker encodes (unique per org when set).
 */
const machineSchema = new Schema(
  {
    orgId: { type: String, required: true, index: true },
    locationId: {
      type: Schema.Types.ObjectId,
      ref: "Location",
      required: true,
      index: true,
    },
    name: { type: String, required: true, trim: true },
    kind: { type: String, enum: ["snack", "drink", "combo"], required: true },
    make: { type: String, default: null, trim: true },
    model: { type: String, default: null, trim: true },
    serial: { type: String, default: null, trim: true },
    tagCode: { type: String, default: null, trim: true },
    // Layout lineage only — slots below is this machine's own snapshot.
    templateId: {
      type: Schema.Types.ObjectId,
      ref: "MachineTemplate",
      default: null,
    },
    // The machine face: one array per shelf, slot codes in walking order.
    // Stored structurally (not flat) so grids render exactly as authored —
    // no letter-prefix inference anywhere downstream.
    slots: { type: [[String]], default: [] },
    cardReader: {
      type: new Schema(
        {
          provider: { type: String, enum: ["nayax", "cantaloupe"], required: true },
          deviceId: { type: String, required: true, trim: true },
        },
        { _id: false },
      ),
      default: null,
    },
    // When the reader went on this machine; null until someone says. Beside
    // cardReader, not in it, so a client that rewrites cardReader can't erase it.
    cardReaderLinkedAt: { type: Date, default: null },
    // Saved with a link and cleared once its sales are moved. Null, or missing on
    // an older machine, means finished.
    unfinishedCardReaderLink: {
      type: new Schema(
        {
          attemptId: { type: String, required: true },
          previouslyLinkedAt: { type: Date, default: null },
        },
        { _id: false },
      ),
      default: null,
    },
    // Card reader codes that don't match their slot by number.
    slotCodeMappings: {
      type: [
        new Schema(
          {
            reportedSlotCode: { type: String, required: true },
            slotCode: { type: String, required: true },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    active: { type: Boolean, default: true },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

machineSchema.index({ orgId: 1, createdAt: -1 });
machineSchema.index({ orgId: 1, updatedAt: -1 });
// Supports the tagCode-uniqueness check and the QR-scan lookup.
machineSchema.index({ orgId: 1, tagCode: 1 });
// A card reader is on one machine at a time.
machineSchema.index(
  { orgId: 1, "cardReader.provider": 1, "cardReader.deviceId": 1 },
  {
    unique: true,
    partialFilterExpression: {
      deletedAt: { $type: "null" },
      "cardReader.deviceId": { $type: "string" },
    },
  },
);

export const MachineModel = model("Machine", machineSchema);
