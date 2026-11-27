import mongoose from 'mongoose';

export const ASSIGNMENT_STATUSES = [
  'pending',
  'accepted',
  'rejected',
  'in_progress',
  'completed',
  'cancelled',
];

export const ACTIVE_ASSIGNMENT_STATUSES = [
  'pending',
  'accepted',
  'in_progress',
];

const assignmentSchema = new mongoose.Schema(
  {
    incidentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Incident',
      required: true,
    },
    volunteerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Volunteer',
      required: true,
    },
    orgId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
    },
    assignedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    status: {
      type: String,
      enum: ASSIGNMENT_STATUSES,
      default: 'pending',
      required: true,
    },
    requiredSkills: {
      type: [String],
      default: [],
    },
    requiredEquipment: {
      type: [String],
      default: [],
    },
    assignedAt: {
      type: Date,
      default: Date.now,
      required: true,
    },
    respondedAt: {
      type: Date,
      default: null,
    },
    startedAt: {
      type: Date,
      default: null,
    },
    completedAt: {
      type: Date,
      default: null,
    },
    cancelledAt: {
      type: Date,
      default: null,
    },
    rejectionReason: {
      type: String,
      default: null,
      trim: true,
      maxlength: 500,
    },
    cancellationReason: {
      type: String,
      default: null,
      trim: true,
      maxlength: 500,
    },
  },
  { timestamps: true }
);

// Prevent duplicate active assignments for the same incident and volunteer
assignmentSchema.index(
  { incidentId: 1, volunteerId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: { $in: ACTIVE_ASSIGNMENT_STATUSES },
    },
  }
);

// Query indexes for organization, volunteer, and incident lookups
assignmentSchema.index({ orgId: 1, status: 1, createdAt: -1 });
assignmentSchema.index({ volunteerId: 1, status: 1, assignedAt: -1 });
assignmentSchema.index({ incidentId: 1, status: 1 });

export default mongoose.model('Assignment', assignmentSchema);
