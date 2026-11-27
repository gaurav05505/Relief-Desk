import mongoose from 'mongoose'; 


export async function connectDb(){
    try {
        
        await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/RD');
        console.log("MongoDb connected" , mongoose.connection.name);


    } catch (error) {
        console.error("MongoDb connection error " , error.message);
        throw error;
    }
}