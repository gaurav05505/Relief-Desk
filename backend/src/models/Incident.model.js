import mongoose from 'mongoose';

export const INCIDENT_TYPES = [
  'flood',
  'medical',
  'fire',
  'earthquake',
  'cyclone',
  'landslide',
  'accident',
  'food_water',
  'rescue',
  'other',
];

export const INCIDENT_URGENCIES = ['critical', 'high', 'medium', 'low'];

export const INCIDENT_STATUSES = [
  'open',
  'active',
  'pending_review',
  'awaiting_volunteer',
  'dispatched',
  'resolved',
  'closed',
  'rejected',
];

export const INCIDENT_REVIEW_STATUSES = [
  'pending_review',
  'approved',
  'possible_duplicate',
  'needs_location_review',
  'needs_more_info',
  'rejected',
];

const countMetricSchema = new mongoose.Schema(
  {
    reported: {
      type: Number,
      min: 0,
      default: 0,
    },
    verified: {
      type: Number,
      min: 0,
      default: null,
    },
  },
  { _id: false }
);

const requiredResourceSchema = new mongoose.Schema(
  {
    resource: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
    },
    quantity: {
      type: Number,
      min: 0,
      default: 1,
    },
    unit: {
      type: String,
      default: 'units',
      trim: true,
    },
    priority: {
      type: String,
      enum: ['critical', 'high', 'medium', 'low'],
      default: 'medium',
    },
    source: {
      type: String,
      enum: ['reported', 'verified', 'manual'],
      default: 'reported',
    },
  },
  { _id: false }
);

const availableResourceSchema = new mongoose.Schema(
  {
    resource: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
    },
    quantity: {
      type: Number,
      min: 0,
      default: 0,
    },
    unit: {
      type: String,
      default: 'units',
      trim: true,
    },
    volunteerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Volunteer',
      default: null,
    },
  },
  { _id: false }
);

const fulfilledResourceSchema = new mongoose.Schema(
  {
    resource: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
    },
    quantity: {
      type: Number,
      min: 0,
      default: 0,
    },
    unit: {
      type: String,
      default: 'units',
      trim: true,
    },
  },
  { _id: false }
);

const resourceShortageSchema = new mongoose.Schema(
  {
    resource: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
    },
    required: {
      type: Number,
      min: 0,
      default: 0,
    },
    fulfilled: {
      type: Number,
      min: 0,
      default: 0,
    },
    remaining: {
      type: Number,
      min: 0,
      default: 0,
    },
    availableCapacity: {
      type: Number,
      min: 0,
      default: 0,
    },
    shortage: {
      type: Number,
      min: 0,
      default: 0,
    },
    unit: {
      type: String,
      default: 'units',
      trim: true,
    },
  },
  { _id: false }
);

const suggestedVolunteerSchema = new mongoose.Schema(
  {
    volunteerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Volunteer',
      required: true,
    },
    distanceMeters: {
      type: Number,
      min: 0,
      default: null,
    },
    score: {
      type: Number,
      min: 0,
      default: 0,
    },
    matchedEquipment: {
      type: [String],
      default: [],
    },
    matchedSkills: {
      type: [String],
      default: [],
    },
    capacity: {
      type: Number,
      min: 0,
      default: null,
    },
    capacityStatus: {
      type: String,
      enum: ['verified', 'unknown'],
      default: 'unknown',
    },
    verifiedCapacity: {
      type: Map,
      of: Number,
      default: null,
    },
  },
  { _id: false }
);

const volunteerRequirementSchema = new mongoose.Schema(
  {
    estimatedAdditionalVolunteers: {
      type: Number,
      min: 0,
      default: null,
    },
    requiredSkills: {
      type: [String],
      default: [],
    },
    requiredEquipment: {
      type: [String],
      default: [],
    },
    confidence: {
      type: String,
      enum: [
        'high',
        'medium',
        'insufficient_capacity_data',
        'no_volunteers_available',
        'fulfilled',
      ],
      default: 'insufficient_capacity_data',
    },
  },
  { _id: false }
);

const incidentSchema = new mongoose.Schema(
  {
    orgId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
    },
    type: {
      type: String,
      enum: INCIDENT_TYPES,
      required: true,
    },
    urgency: {
      type: String,
      enum: INCIDENT_URGENCIES,
      default: 'medium',
    },
    peopleCount: {
      type: Number,
      min: 0,
      default: 1,
    },
    affectedCount: {
      type: countMetricSchema,
      default: () => ({ reported: 0, verified: null }),
    },
    trappedCount: {
      type: countMetricSchema,
      default: () => ({ reported: 0, verified: null }),
    },
    injuredCount: {
      type: countMetricSchema,
      default: () => ({ reported: 0, verified: null }),
    },
    rescuedCount: {
      type: Number,
      min: 0,
      default: 0,
    },
    description: {
      type: String,
      default: '',
      trim: true,
    },
    summary: {
      type: String,
      required: true,
      trim: true,
    },
    additionalInfo: {
      type: [String],
      default: [],
    },
    locationText: {
      type: String,
      default: '',
      trim: true,
    },
    location: {
      type: {
        type: String,
        enum: ['Point'],
      },
      coordinates: {
        type: [Number], // [longitude, latitude]
        validate: {
          validator: (coords) =>
            coords === undefined ||
            coords === null ||
            (Array.isArray(coords) &&
              coords.length === 2 &&
              coords[0] >= -180 &&
              coords[0] <= 180 &&
              coords[1] >= -90 &&
              coords[1] <= 90),
          message: 'location.coordinates must be [longitude, latitude]',
        },
      },
    },
    needsLocationReview: {
      type: Boolean,
      default: false,
    },
    locationConfidence: {
      type: String,
      enum: ['high', 'medium', 'low', 'none'],
      default: 'none',
    },
    locationSource: {
      type: String,
      enum: ['explicit_coordinates', 'geocoder', 'manual', 'none'],
      default: 'none',
    },
    reportIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Message',
      },
    ],
    reportCount: {
      type: Number,
      min: 1,
      default: 1,
    },
    confidenceLevel: {
      type: String,
      enum: ['high', 'medium', 'low'],
      default: 'medium',
    },
    confidenceReason: {
      type: String,
      default: '',
    },
    requiredResources: {
      type: [requiredResourceSchema],
      default: [],
    },
    fulfilledResources: {
      type: [fulfilledResourceSchema],
      default: [],
    },
    availableResources: {
      type: [availableResourceSchema],
      default: [],
    },
    resourceShortages: {
      type: [resourceShortageSchema],
      default: [],
    },
    volunteerRequirement: {
      type: volunteerRequirementSchema,
      default: () => ({
        estimatedAdditionalVolunteers: null,
        requiredSkills: [],
        requiredEquipment: [],
        confidence: 'insufficient_capacity_data',
      }),
    },
    requiredSkills: {
      type: [String],
      default: [],
    },
    requiredEquipment: {
      type: [String],
      default: [],
    },
    status: {
      type: String,
      enum: INCIDENT_STATUSES,
      default: 'open',
    },
    reviewStatus: {
      type: String,
      enum: INCIDENT_REVIEW_STATUSES,
      default: 'pending_review',
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
    reviewReason: {
      type: String,
      default: null,
      trim: true,
      maxlength: 1000,
    },
    reviewHistory: {
      type: [
        new mongoose.Schema(
          {
            reviewStatus: {
              type: String,
              enum: [
                'pending_review',
                'approved',
                'possible_duplicate',
                'needs_location_review',
                'needs_more_info',
                'rejected',
              ],
              required: true,
            },
            reviewedBy: {
              type: mongoose.Schema.Types.ObjectId,
              ref: 'User',
              required: true,
            },
            reviewedAt: {
              type: Date,
              required: true,
            },
            reason: {
              type: String,
              default: null,
              trim: true,
              maxlength: 1000,
            },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
    duplicateCandidateId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Incident',
      default: null,
    },
    duplicateOf: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Incident',
      default: null,
    },
    duplicateResolution: {
      type: new mongoose.Schema(
        {
          status: {
            type: String,
            enum: ['unresolved', 'confirmed_duplicate', 'marked_separate'],
            default: 'unresolved',
          },
          canonicalIncidentId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Incident',
            default: null,
          },
          resolvedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            default: null,
          },
          resolvedAt: {
            type: Date,
            default: null,
          },
          reason: {
            type: String,
            default: null,
            trim: true,
            maxlength: 1000,
          },
        },
        { _id: false }
      ),
      default: () => ({
        status: 'unresolved',
        canonicalIncidentId: null,
        resolvedBy: null,
        resolvedAt: null,
        reason: null,
      }),
    },
    lastStatusChangedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    lastStatusChangedAt: {
      type: Date,
      default: null,
    },
    lastStatusChangeReason: {
      type: String,
      default: null,
      trim: true,
      maxlength: 1000,
    },
    statusHistory: {
      type: [
        new mongoose.Schema(
          {
            fromStatus: {
              type: String,
              default: null,
            },
            toStatus: {
              type: String,
              required: true,
            },
            changedBy: {
              type: mongoose.Schema.Types.ObjectId,
              ref: 'User',
              required: true,
            },
            changedAt: {
              type: Date,
              required: true,
            },
            reason: {
              type: String,
              default: null,
              trim: true,
              maxlength: 1000,
            },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
    suggestedVolunteerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Volunteer',
      default: null,
    },
    suggestedVolunteers: {
      type: [suggestedVolunteerSchema],
      default: [],
    },
    assignedVolunteerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Volunteer',
      default: null,
    },
    declinedVolunteerIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Volunteer',
      },
    ],
  },
  { timestamps: true }
);

incidentSchema.index({ location: '2dsphere' }, { sparse: true });
incidentSchema.index({ orgId: 1, status: 1, createdAt: -1 });
incidentSchema.index({ orgId: 1, type: 1, createdAt: -1 });
incidentSchema.index({ orgId: 1, reviewStatus: 1, createdAt: -1 });
incidentSchema.index({ orgId: 1, duplicateOf: 1 });
incidentSchema.index({ orgId: 1, reportIds: 1 });

export default mongoose.model('Incident', incidentSchema);
