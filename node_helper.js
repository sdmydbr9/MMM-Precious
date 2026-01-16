/* MagicMirror Module: MMM-Precious
 * Fixed: Hybrid Fetch (Latest for Price, Timeseries for Graph)
 */

const NodeHelper = require("node_helper");

module.exports = NodeHelper.create({
  start: function() {
    console.log("[MMM-Precious] Helper started...");
  },

  socketNotificationReceived: function(notification, payload) {
    if (notification === "GET_METAL_DATA") {
      this.getAllData(payload);
    }
  },

  getAllData: async function(config) {
    const results = {};
    
    // 1. Setup Dates
    const today = new Date();
    const endDate = today.toISOString().split('T')[0];
    
    let startDate = new Date();
    let daysToSubtract = 7;
    if (config.range === "M") daysToSubtract = 30;
    if (config.range === "Y") daysToSubtract = 365;
    
    startDate.setDate(today.getDate() - daysToSubtract);
    const startDateStr = startDate.toISOString().split('T')[0];

    // 2. Fetch Data for each metal
    for (const metal of config.metals) {
      try {
        // --- A. Fetch Accurate Spot Price (Respects Currency/Unit) ---
        // We use the 'latest' endpoint because it reliably converts currency (e.g., INR)
        const latestUrl = `https://api.metals.dev/v1/latest?api_key=${config.apiKey}&metal=${metal}&currency=${config.currency}&unit=${config.unit}`;
        const latestResp = await fetch(latestUrl);
        const latestData = await latestResp.json();
        
        // --- B. Fetch History (For Graph & Trends) ---
        // We use 'timeseries'. If this defaults to USD, we utilize the % change.
        const historyUrl = `https://api.metals.dev/v1/timeseries?api_key=${config.apiKey}&metal=${metal}&currency=${config.currency}&unit=${config.unit}&start_date=${startDateStr}&end_date=${endDate}`;
        const historyResp = await fetch(historyUrl);
        const historyData = await historyResp.json();

        // Check if we have valid spot price
        if (latestData.status === "success" && latestData.metals && latestData.metals[metal]) {
            const accurateSpot = latestData.metals[metal];
            
            // Default values if history fails
            let dayPct = 0;
            let dayAbs = 0;
            let rangePct = 0;
            let historyPrices = [];

            // Process History if available
            if (historyData.status === "success" && historyData.rates) {
                // Parse 'rates' object to array
                const pricesArray = [];
                Object.keys(historyData.rates).forEach(dateKey => {
                    const entry = historyData.rates[dateKey];
                    if (entry.metals && entry.metals[metal]) {
                        pricesArray.push({ date: dateKey, price: entry.metals[metal] });
                    }
                });
                
                // Sort Oldest -> Newest
                pricesArray.sort((a, b) => new Date(a.date) - new Date(b.date));

                if (pricesArray.length > 1) {
                    const latestHist = pricesArray[pricesArray.length - 1].price;
                    const yesterdayHist = pricesArray.length >= 2 ? pricesArray[pricesArray.length - 2].price : pricesArray[0].price;
                    const startHist = pricesArray[0].price;

                    // Calculate Percentages (Works even if history is USD and Spot is INR)
                    dayPct = ((latestHist - yesterdayHist) / yesterdayHist) * 100;
                    rangePct = ((latestHist - startHist) / startHist) * 100;

                    // Calculate Absolute Change in User's Currency (INR)
                    // Abs = Current_Spot_INR * (Pct / 100)
                    dayAbs = accurateSpot * (dayPct / 100);

                    // Map history for graph
                    historyPrices = pricesArray.map(p => p.price);
                }
            }

            results[metal] = {
                currentPrice: accurateSpot, // Shows correct INR price
                dayAbs: dayAbs,             // Calculated INR change
                dayPct: dayPct,
                rangeAbs: 0, // Not used in UI currently, but could be calculated similarly
                rangePct: rangePct,
                history: historyPrices
            };

            console.log(`[MMM-Precious] ${metal}: Spot ${accurateSpot} ${config.currency}. Day Change: ${dayPct.toFixed(2)}%`);

        } else {
            console.error(`[MMM-Precious] Latest price fetch failed for ${metal}`, latestData);
        }

      } catch (err) {
        console.error(`[MMM-Precious] Error processing ${metal}:`, err);
      }
    }

    this.sendSocketNotification("METAL_DATA_RESULT", results);
  }
});
