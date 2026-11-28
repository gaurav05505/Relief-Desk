import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
    {
        name: {
            type: String, 
            required: true, 
            trim: true,
        }, 
        email: {
            type: String, 
            required: true,
            unique: true,
            lowercase: true,
            trim: true,
        }, 
        passwordHash: {
            type: 'string', 
            required: true, 
        },
        role: {
            type: 'string', 
            enum: ['coordinator', 'admin', 'volunteer'],
            default: 'coordinator',
        }, 
        orgIds: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: 'Organization',
            },
        ],
        isSimulated: {
            type: Boolean,
            default: false,
        },

    }, 
    {timestamps: true}
)

export default mongoose.model('User', userSchema);