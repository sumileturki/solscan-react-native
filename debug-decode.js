const fs = require('fs');
const { Connection, PublicKey } = require('@solana/web3.js');
const { Program } = require('@coral-xyz/anchor');
const IDL = require('./src/anchor_p2p.json');

const P2P_PROGRAM_ID = new PublicKey("5ZMDhXcxiBHFKMh1n7CGU7eZ74VJwiLBqjCy7Fpw25bq");

async function run() {
  const connection = new Connection("https://api.devnet.solana.com", "confirmed");
  
  // Set up dummy program just for decoding
  const program = new Program(IDL, { connection });

  console.log("Fetching program accounts...");
  const rawAccounts = await connection.getProgramAccounts(P2P_PROGRAM_ID);
  
  console.log(`Found ${rawAccounts.length} accounts.`);
  
  for (const raw of rawAccounts) {
    try {
      const data = program.coder.accounts.decode("p2POrder", raw.account.data);
      console.log("✅ Successfully decoded an account!");
      console.log(JSON.stringify(data, null, 2));
    } catch (err) {
      console.log(`❌ Failed to decode pubkey ${raw.pubkey.toBase58()}:`, err.message);
    }
  }
}

run().catch(console.error);
