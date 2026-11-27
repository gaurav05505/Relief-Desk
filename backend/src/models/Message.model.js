import mongoose from 'mongoose';

const messageSchema = new mongoose.Schema(
  {
    orgId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
    },
    incidentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Incident',
      default: null,
    },
    candidateIncidentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Incident',
      default: null,
    },
    sessionId: {
      type: String,
      required: true,
      trim: true,
    },
    rawText: {
      type: String,
      default: '',
      trim: true,
    },
    audioUrl: {
      type: String,
      default: null,
    },
    language: {
      type: String,
      default: 'en',
    },
    victimLocation: {
      type: {
        type: String,
        enum: ['Point'],
      },
      coordinates: {
        type: [Number],
        default: undefined,
      },
    },
    locationText: {
      type: String,
      trim: true,
      default: null,
    },
    status: {
      type: String,
      enum: ['pending', 'processing', 'processed', 'failed'],
      default: 'pending',
    },
    triageOutcome: {
      type: String,
      enum: [
        'NEW_INCIDENT',
        'DUPLICATE',
        'POSSIBLE_DUPLICATE',
        'NEEDS_LOCATION_REVIEW',
        null,
      ],
      default: null,
    },
    triageReason: {
      type: String,
      default: null,
    },
    extractedData: {
      situation: {
        type: String,
        default: null,
      },
      category: {
        type: String,
        enum: [
          'flood',
          'fire',
          'medical',
          'earthquake',
          'cyclone',
          'landslide',
          'accident',
          'other',
          null,
        ],
        default: null,
      },
      number_of_people: {
        type: Number,
        default: null,
      },
      trapped: {
        type: Number,
        default: null,
      },
      injuries: {
        type: Number,
        default: null,
      },
      urgency: {
        type: String,
        enum: ['critical', 'high', 'medium', 'low', null],
        default: null,
      },
      urgent_needs: {
        type: [String],
        default: [],
      },
      location: {
        mentioned: {
          type: String,
          default: null,
        },
        is_specific: {
          type: Boolean,
          default: false,
        },
        latitude: {
          type: Number,
          default: null,
        },
        longitude: {
          type: Number,
          default: null,
        },
        location_confidence: {
          type: String,
          enum: ['high', 'medium', 'low', 'none'],
          default: 'none',
        },
        source: {
          type: String,
          enum: ['explicit_coordinates', 'geocoder', 'ai_text', 'none'],
          default: 'none',
        },
      },
      additional_info: {
        type: String,
        default: null,
      },
      summary: {
        type: String,
        default: null,
      },
      confidence: {
        type: Number,
        min: 0,
        max: 1,
        default: null,
      },
    },
  },
  { timestamps: true }
);

messageSchema.index({ orgId: 1, incidentId: 1, createdAt: -1 });
messageSchema.index({ orgId: 1, sessionId: 1, createdAt: 1 });
messageSchema.index({ orgId: 1, triageOutcome: 1, createdAt: -1 });

export default mongoose.model('Message', messageSchema);
