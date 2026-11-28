import mongoose from "mongoose";

const OrganizationSchema = new mongoose.Schema({
    name: {
        type : String , 
        required : true, 
        trim: true, 
    }, 
    slug: {
        type: String,
        required: true,
        unique: true,
        lowercase: true,
        trim: true,
    }, 
    type: {
        type: String, 
        enum: ['DDMA' , 'NGO' , 'helpline' , 'other'], 
        default: 'NGO', 
    }, 
    region: {
      type: String,
      required: true,
      trim: true,
    },
    mapCenter: {
      type: {
        type: String,
        enum: ['Point'],
        default: 'Point',
      },
      coordinates: {
        type: [Number], // [longitude, latitude]
        required: true,
      },
    },
    isDemo: {
      type: Boolean,
      default: false,
    },
} , { timestamps: true })

export default mongoose.model('Organization', OrganizationSchema);