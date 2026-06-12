import mongoose from 'mongoose';

// Persistence, not live state (§2.4): live match state lives in server
// memory; the embedded stateSnapshot is written once per resolved month and
// at match end — never per action. The snapshot is always read/written as
// one unit (§5.3).
const matchSchema = new mongoose.Schema(
  {
    roomCode: { type: String, required: true, index: true },
    hostUserId: { type: String, default: null },
    // Config snapshot taken at match start, for reproducibility (§5.3).
    configSnapshot: { type: mongoose.Schema.Types.Mixed, required: true },
    players: [
      {
        _id: false,
        userId: { type: String, required: true },
        username: String,
        partyId: Number,
        partyName: String,
        theta: { econ: Number, auth: Number },
      },
    ],
    status: { type: String, enum: ['lobby', 'active', 'finished'], default: 'active' },
    currentTerm: { type: Number, default: 0 },
    currentMonth: { type: Number, default: 0 },
    stateSnapshot: { type: mongoose.Schema.Types.Mixed, default: null },
    winner: { type: Number, default: null }, // partyId
  },
  { timestamps: true, minimize: false },
);

export const Match = mongoose.model('Match', matchSchema);
