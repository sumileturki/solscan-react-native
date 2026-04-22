const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
const { Connection, PublicKey } = require('@solana/web3.js');
const { Program, AnchorProvider, Wallet } = require('@coral-xyz/anchor');
const IDL = require('./src/anchor_p2p.json');

// Setup environment and DB
const PORT = process.env.PORT || 3000;
const MONGO_URI = process.env.MONGO_URI || 'mongodb+srv://dashhello33_db_user:rm1NY8NOBGbk9AGy@cluster0.p3p60bt.mongodb.net/anchor_p2p';

mongoose.connect(MONGO_URI)
  .then(() => console.log('✅ Connected to MongoDB Backend Indexer'))
  .catch((err) => console.error('❌ MongoDB Connection Error:', err));

// Define Schema
const OrderSchema = new mongoose.Schema({
  id: { type: String, required: true },
  pdaAddress: { type: String, required: true, unique: true },
  maker: { type: String, required: true },
  makerUpi: { type: String, required: true },
  solAmount: { type: Number, required: true },
  pricePerSol: { type: Number, required: true },
  status: { type: String, required: true },
  buyerAddress: { type: String },
  buyerUtr: { type: String },
  updatedAt: { type: Date, default: Date.now }
});

const P2POrderModel = mongoose.model('P2POrder', OrderSchema);

// Setup Express
const app = express();
app.use(cors());
app.use(express.json());

// Expose standard REST API
app.get('/orders', async (req, res) => {
  try {
    // Return all orders sorted by ID descending
    const orders = await P2POrderModel.find().lean();
    orders.sort((a, b) => parseInt(b.id) - parseInt(a.id));
    res.json(orders);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Start Indexer Daemon
const startIndexer = () => {
  const connection = new Connection("https://api.devnet.solana.com", "confirmed");
  const P2P_PROGRAM_ID = new PublicKey("5ZMDhXcxiBHFKMh1n7CGU7eZ74VJwiLBqjCy7Fpw25bq");
  
  // Create dummy read-only provider
  const dummyWallet = { publicKey: PublicKey.default, signTransaction: () => {}, signAllTransactions: () => {} };
  const provider = new AnchorProvider(connection, dummyWallet, {});
  const program = new Program(IDL, provider);

  const mapAnchorStatus = (statusObj) => {
    if (statusObj.open) return "open";
    if (statusObj.locked) return "locked";
    if (statusObj.paid) return "paid";
    if (statusObj.completed) return "completed";
    if (statusObj.cancelled) return "cancelled";
    return "open";
  };

  const syncBlockchainToMongo = async () => {
    try {
      const rawAccounts = await connection.getProgramAccounts(P2P_PROGRAM_ID);
      let newCount = 0;
      let updateCount = 0;

      for (const raw of rawAccounts) {
        try {
          // Decode raw Buffer using Anchor's coder specifically designed for this program
          const data = program.coder.accounts.decode("p2POrder", raw.account.data);
          
          const orderDoc = {
            id: data.orderId.toString(),
            pdaAddress: raw.pubkey.toBase58(),
            maker: data.maker.toBase58(),
            makerUpi: data.makerUpi,
            solAmount: data.solAmount.toNumber() / 1e9,
            pricePerSol: data.pricePerSol.toNumber(),
            status: mapAnchorStatus(data.status),
            buyerAddress: data.buyer ? data.buyer.toBase58() : undefined,
            buyerUtr: data.buyerUtr || undefined,
            updatedAt: new Date()
          };

          // Upsert into MongoDB
          const result = await P2POrderModel.findOneAndUpdate(
            { pdaAddress: orderDoc.pdaAddress },
            { $set: orderDoc },
            { upsert: true, returnDocument: 'before' } // returns old doc indicating if we inserted
          );
          
          if (!result) newCount++;
          else updateCount++;

        } catch (e) {
          // Skip invalid or legacy structs (Vault PDAs or old schemas)
        }
      }
      
      console.log(`[Indexer] Synced. Inserts: ${newCount}, Updates: ${updateCount}`);
    } catch (e) {
      console.error("[Indexer] RPC Fetch Failed:", e.message);
    }
  };

  // Run Indexer immediately, then every 10 seconds
  console.log("🚀 Starting Blockchain Background Indexer...");
  syncBlockchainToMongo();
  setInterval(syncBlockchainToMongo, 10000);
};

// Bind Server
app.listen(PORT, '0.0.0.0', () => {
  console.log(`🌐 API Server is running on http://0.0.0.0:${PORT}`);
  startIndexer();
});
