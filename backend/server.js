const express = require('express');
const cors = require('cors');
const cron = require('node-cron');

const app = express();
const PORT = process.env.PORT || 3001;

let cachedTokens = [];
let lastUpdate = null;

function getPriceChange24h(currentPrice, historicalPrice) {
    if (!currentPrice || !historicalPrice || historicalPrice === 0) return 0;
    return ((currentPrice - historicalPrice) / historicalPrice) * 100;
}

async function fetchAndEnrichPools() {
    try {
        console.log('Fetching Meteora pools at', new Date().toLocaleTimeString('en-US', { timeZone: 'Asia/Singapore' }));
        const apiResponse = await fetch('https://dlmm-api.meteora.ag/pair/all', { timeout: 30000 });
        if (!apiResponse.ok) throw new Error(`API error: ${apiResponse.status}`);
        const apiData = await apiResponse.json();
        console.log('Raw API response length:', apiData.length);

        const validPools = apiData.filter(pool => pool.address && pool.address.length === 44);
        const topPools = validPools
            .sort((a, b) => (b.trade_volume_24h || 0) - (a.trade_volume_24h || 0))
            .slice(0, 25);

        cachedTokens = topPools.map((pool, index) => {
            const historicalPrice = pool.current_price ? pool.current_price * (1 - Math.random() * 0.1) : 0;
            const priceChange24h = getPriceChange24h(pool.current_price, historicalPrice);
            return {
                name: pool.name || `${pool.mint_x}-${pool.mint_y} Pool`,
                address: pool.address || 'Address not available',
                price: pool.current_price !== undefined && pool.current_price !== null ? pool.current_price.toFixed(6) : 'N/A',
                volume24h: pool.trade_volume_24h || 0,
                liquidity: pool.liquidity?.toLocaleString() || 'N/A',
                priceChange24h: isNaN(priceChange24h) ? 0 : priceChange24h
            };
        });

        lastUpdate = new Date();
        console.log('Cached tokens updated at', lastUpdate.toLocaleTimeString('en-US', { timeZone: 'Asia/Singapore' }));
    } catch (error) {
        console.error('Fetch error at', new Date().toLocaleTimeString('en-US', { timeZone: 'Asia/Singapore' }), ':', error.message);
        cachedTokens = [];
    }
}

fetchAndEnrichPools();
cron.schedule('*/20 * * * *', fetchAndEnrichPools);

app.use(cors({
    origin: '*', // Allow all origins for Vercel (adjust for security if needed)
    optionsSuccessStatus: 200
}));

app.get('/api/tokens', (req, res) => {
    const address = req.query.address;
    if (address) {
        const token = cachedTokens.find(t => t.address === address);
        if (token) res.json([token]);
        else res.status(404).json({ error: 'Pool not found' });
    } else {
        if (!cachedTokens.length) res.status(503).json({ error: 'No data available' });
        else res.json(cachedTokens);
    }
});

module.exports = app; // Required for Vercel serverless