
import mongoose from 'mongoose';

const volunteerSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },

    name: {
      type: String,
      required: true,
      trim: true,
    },

    phone: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },

    equipment: {
      type: [String],
      default: [],
    },

    skills: {
      type: [String], // e.g., ['water_rescue', 'first_aid', 'boat_operation']
      default: [],
    },

    // Per-resource verified operational capacity (null when unverified/unknown)
    verifiedCapacity: {
      type: Map,
      of: Number,
      default: null,
    },

    capacityVerifiedAt: {
      type: Date,
      default: null,
    },

    location: {
      type: {
        type: String,
        enum: ['Point'],
        default: 'Point',
        required: true,
      },
      coordinates: {
        type: [Number],
        required: true,
      },
    },

    // Volunteer-controlled availability
    availability: {
      type: String,
      enum: ['available', 'busy', 'offline'],
      default: 'offline',
    },

    // Current deployment
    activeAssignmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Assignment',
      default: null,
    },

    needsAssistance: {
      type: Boolean,
      default: false,
    },

    locationUpdatedAt: {
      type: Date,
      default: Date.now,
    },

    lastStatusUpdatedAt: {
      type: Date,
      default: Date.now,
    },

    orgId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
    }
  },
  { timestamps: true }
);

volunteerSchema.index(
  { userId: 1 },
  {
    unique: true,
    partialFilterExpression: { userId: { $type: 'objectId' } },
  }
);
volunteerSchema.index({ location: '2dsphere' });

volunteerSchema.index({
    orgId: 1,
    availability: 1,
    equipment: 1,
});
volunteerSchema.index({
    orgId: 1,
    availability: 1,
    skills: 1,
});

export default mongoose.model('Volunteer', volunteerSchema);
