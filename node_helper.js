/* MagicMirror Module: MMM-Precious
 * Fix: FORCE APPEND Today's rate to cache.json
 */

const NodeHelper = require("node_helper");
const fs = require("fs");
const path = require("path");

module.exports = NodeHelper.create({
    start: function() {
        console.log("[MMM-Precious] Helper started...");
        this.cacheFile = path.join(__dirname, "cache.json");
        this.cache = this.loadCache();
    },

    socketNotificationReceived: function(notification, payload) {
        if (notification === "GET_METAL_DATA") {
            this.processData(payload);
        }
    },

    processData: async function(config) {
        const todayStr = new Date().toISOString().split('T')[0]; // "2026-01-24"
        
        // 1. Fetch REAL-TIME Spot Price
        const spotUrl = `https://api.metals.dev/v1/latest?api_key=${config.apiKey}&currency=${config.currency}&unit=${config.unit}`;
        
        try {
            const response = await fetch(spotUrl);
            const spotData = await response.json();

            if (spotData.status === "success" && spotData.metals) {
                let cacheChanged = false;

                for (const metal of config.metals) {
                    if (!spotData.metals[metal]) continue;

                    const currentPrice = spotData.metals[metal];
                    
                    // Initialize if missing
                    if (!this.cache[metal]) this.cache[metal] = { history: [] };
                    
                    const history = this.cache[metal].history;

                    // --- FORCE UPDATE LOGIC ---
                    if (history.length === 0) {
                        // Case A: Empty History -> Create First Entry
                        history.push({ date: todayStr, price: currentPrice });
                        cacheChanged = true;
                        console.log(`[MMM-Precious] Cache initialized for ${metal}.`);
                    } else {
                        // Sort to ensure we are looking at the end
                        history.sort((a, b) => new Date(a.date) - new Date(b.date));
                        const lastEntry = history[history.length - 1];

                        if (lastEntry.date === todayStr) {
                            // Case B: Entry for Today exists -> UPDATE IT (Live Candle)
                            // Only save if price changed slightly to avoid disk thrashing? 
                            // For safety, we just update it.
                            if (lastEntry.price !== currentPrice) {
                                lastEntry.price = currentPrice;
                                cacheChanged = true;
                            }
                        } else {
                            // Case C: Last entry is old (Yesterday or T-2) -> APPEND TODAY
                            console.log(`[MMM-Precious] New day detected for ${metal} (Last: ${lastEntry.date}). Appending Today: ${currentPrice}`);
                            
                            // Optional: If gap is huge (stuck at T-2), we can fill T-1 with the same price 
                            // to make the graph smooth, but strictly we just append Today.
                            history.push({ date: todayStr, price: currentPrice });
                            cacheChanged = true;
                        }
                    }

                    // Trim if too big (keep last 365)
                    if (history.length > 365) {
                        this.cache[metal].history = history.slice(-365);
                        cacheChanged = true;
                    }

                    // --- PREPARE FRONTEND DATA ---
                    // Calculate Changes (Today vs Yesterday)
                    // Note: If we just appended Today, 'yesterday' is the 2nd to last item
                    const len = history.length;
                    const prevPrice = len > 1 ? history[len - 2].price : currentPrice;
                    
                    // Range (e.g., 30 days ago)
                    let rangeDays = 30; // Default M
                    if (config.range === "W") rangeDays = 7;
                    if (config.range === "Y") rangeDays = 365;
                    const rangeIndex = Math.max(0, len - rangeDays);
                    const rangePrice = history[rangeIndex].price;

                    const dayPct = prevPrice > 0 ? ((currentPrice - prevPrice) / prevPrice) * 100 : 0;
                    const dayAbs = currentPrice - prevPrice;
                    const rangePct = rangePrice > 0 ? ((currentPrice - rangePrice) / rangePrice) * 100 : 0;

                    const graphData = history.map(h => h.price);

                    this.sendSocketNotification("METAL_DATA_RESULT", {
                        ...this.cache, // pass full cache or specific metal results? 
                        // Let's stick to the structure frontend expects:
                        [metal]: {
                            currentPrice: currentPrice,
                            dayAbs: dayAbs,
                            dayPct: dayPct,
                            rangePct: rangePct,
                            history: graphData
                        }
                    });
                }

                // --- SAVE IMMEDIATELY ---
                if (cacheChanged) {
                    this.saveCache();
                    console.log("[MMM-Precious] Cache updated and saved to disk.");
                }

                // Send the FULL payload properly formatted
                // (My loop above sent individual notifications which is wrong, 
                // let's rebundle it correctly below)
                
                const finalPayload = {};
                for (const metal of config.metals) {
                    if (!this.cache[metal] || !this.cache[metal].history) continue;
                    const h = this.cache[metal].history;
                    const cur = spotData.metals[metal];
                    const prev = h.length > 1 ? h[h.length - 2].price : cur;
                    const start = h[Math.max(0, h.length - (config.range === "Y"?365:30))].price;
                    
                    finalPayload[metal] = {
                        currentPrice: cur,
                        dayAbs: cur - prev,
                        dayPct: prev > 0 ? ((cur - prev)/prev)*100 : 0,
                        rangePct: start > 0 ? ((cur - start)/start)*100 : 0,
                        history: h.map(x => x.price)
                    };
                }
                this.sendSocketNotification("METAL_DATA_RESULT", finalPayload);

            } else {
                console.error("[MMM-Precious] API Error:", spotData);
            }

        } catch (err) {
            console.error("[MMM-Precious] Network Error:", err);
        }
    },

    loadCache: function() {
        if (fs.existsSync(this.cacheFile)) {
            try {
                return JSON.parse(fs.readFileSync(this.cacheFile));
            } catch (e) {
                console.error("[MMM-Precious] Corrupt cache. Resetting.");
            }
        }
        return {};
    },

    saveCache: function() {
        fs.writeFileSync(this.cacheFile, JSON.stringify(this.cache, null, 2));
    }
});
