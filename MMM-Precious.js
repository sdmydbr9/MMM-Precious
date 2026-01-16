/* MagicMirror Module: MMM-Precious
 * Fixed: Smooth Transitions via Direct DOM Manipulation
 */

Module.register("MMM-Precious", {
    defaults: {
        apiKey: "",
        metals: ["gold", "silver"],
        currency: "USD",
        unit: "toz",
        historical: true,
        range: "M",
        updateInterval: 60 * 60 * 1000, // Fetch data hourly
        carouselInterval: 6000          // Animate every 6 seconds
    },

    getStyles: function() {
        return ["MMM-Precious.css"];
    },

    start: function() {
        Log.info("Starting module: " + this.name);
        this.preciousData = null;
        this.activeSlide = 0; 
        
        // --- ANIMATION LOOP (Does NOT re-render DOM) ---
        setInterval(() => {
            this.activeSlide = (this.activeSlide + 1) % 3;
            this.updateCarouselClasses(); // Direct DOM manipulation
        }, this.config.carouselInterval);

        this.scheduleUpdate();
    },

    getDom: function() {
        const wrapper = document.createElement("div");
        wrapper.className = "precious-container";

        if (!this.preciousData) {
            wrapper.innerHTML = "Loading Metals...";
            wrapper.className = "dimmed small";
            return wrapper;
        }

        this.config.metals.forEach(metal => {
            if (this.preciousData[metal]) {
                wrapper.appendChild(this.buildMetalCard(metal, this.preciousData[metal]));
            }
        });

        return wrapper;
    },

    buildMetalCard: function(metalName, metalData) {
        const card = document.createElement("div");
        card.className = "metal-row";

        // 1. Static Icon
        const iconCol = document.createElement("div");
        iconCol.className = "static-icon-col";
        const icon = document.createElement("img");
        icon.src = this.file(`assets/${metalName}.png`);
        icon.className = "metal-icon";
        iconCol.appendChild(icon);
        card.appendChild(iconCol);

        // 2. Carousel Container
        const dataCol = document.createElement("div");
        dataCol.className = "carousel-col";

        // Initial class setup
        const getSlideClass = (index) => {
            if (index === this.activeSlide) return "slide active";
            const prevSlide = (this.activeSlide - 1 + 3) % 3; 
            if (index === prevSlide) return "slide exit";
            return "slide"; 
        };

        // --- Slide 0: Spot ---
        const slide0 = document.createElement("div");
        slide0.id = `slide-${metalName}-0`; // UNIQUE ID
        slide0.className = getSlideClass(0);
        slide0.innerHTML = `
            <div class="label">${metalName} SPOT</div>
            <div class="value">${this.formatMoney(metalData.currentPrice)}</div>
        `;
        dataCol.appendChild(slide0);

        // --- Slide 1: Day Change ---
        const isUpDay = metalData.dayAbs >= 0;
        const colorClassDay = isUpDay ? "up" : "down";
        const arrowDay = isUpDay ? "▲" : "▼";
        
        const slide1 = document.createElement("div");
        slide1.id = `slide-${metalName}-1`; // UNIQUE ID
        slide1.className = getSlideClass(1);
        slide1.innerHTML = `
            <div class="label">24H CHANGE</div>
            <div class="value ${colorClassDay}">${arrowDay} ${metalData.dayPct.toFixed(2)}%</div>
            <div class="sub-value ${colorClassDay}">${isUpDay ? "+" : ""}${this.formatMoney(metalData.dayAbs)}</div>
        `;
        dataCol.appendChild(slide1);

        // --- Slide 2: Graph ---
        const isUpHist = metalData.rangePct >= 0;
        const colorClassHist = isUpHist ? "#4cd964" : "#ff3b30";
        
        const slide2 = document.createElement("div");
        slide2.id = `slide-${metalName}-2`; // UNIQUE ID
        slide2.className = getSlideClass(2);
        slide2.classList.add("graph-slide");
        
        const svgGraph = this.renderGraph(metalData.history, colorClassHist);

        slide2.innerHTML = `
            <div class="graph-info">
               <span class="label" style="font-size:9px">${this.config.range} TREND</span>
               <span style="font-weight:bold; color:${colorClassHist}">
                 ${metalData.rangePct > 0 ? "+" : ""}${metalData.rangePct.toFixed(2)}%
               </span>
            </div>
            <div class="graph-container">
                ${svgGraph}
            </div>
        `;
        dataCol.appendChild(slide2);

        card.appendChild(dataCol);
        return card;
    },

    // --- NEW: Helper to update classes without re-rendering HTML ---
    updateCarouselClasses: function() {
        this.config.metals.forEach(metalName => {
            for (let i = 0; i < 3; i++) {
                const el = document.getElementById(`slide-${metalName}-${i}`);
                if (el) {
                    // Logic to determine class
                    let newClass = "slide";
                    if (i === this.activeSlide) {
                        newClass = "slide active";
                    } else {
                        // Calculate "Exit" slide (the one we just left)
                        const prevSlide = (this.activeSlide - 1 + 3) % 3;
                        if (i === prevSlide) newClass = "slide exit";
                    }
                    
                    // Only update if changed to avoid thrashing
                    // Preserves 'graph-slide' class if present
                    if (el.classList.contains("graph-slide")) {
                        el.className = newClass + " graph-slide";
                    } else {
                        el.className = newClass;
                    }
                }
            }
        });
    },

    renderGraph: function(history, color) {
        if (!history || history.length < 2) return "";
        const width = 220; const height = 50; const padding = 2;
        const min = Math.min(...history); const max = Math.max(...history);
        const range = max - min;
        if (range === 0) return ""; 

        const getY = (val) => height - padding - ((val - min) / range) * (height - (padding * 2));
        const getX = (index) => (index / (history.length - 1)) * width;

        let d = `M ${getX(0)} ${getY(history[0])}`;
        for (let i = 1; i < history.length; i++) {
            d += ` L ${getX(i)} ${getY(history[i])}`;
        }
        const dFill = `${d} L ${width} ${height} L 0 ${height} Z`;

        return `
          <svg class="sparkline" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none">
            <defs>
              <linearGradient id="grad-${color}" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" style="stop-color:${color};stop-opacity:0.4" />
                <stop offset="100%" style="stop-color:${color};stop-opacity:0" />
              </linearGradient>
            </defs>
            <path class="fill" d="${dFill}" fill="url(#grad-${color})" />
            <path class="line" d="${d}" stroke="${color}" />
          </svg>
        `;
    },

    formatMoney: function(amount) {
        return new Intl.NumberFormat('en-US', {
            style: 'currency',
            currency: this.config.currency,
            maximumFractionDigits: 0
        }).format(amount);
    },

    scheduleUpdate: function(delay) {
        var nextLoad = this.config.updateInterval;
        if (typeof delay !== "undefined" && delay >= 0) nextLoad = delay;
        var self = this;
        self.sendSocketNotification("GET_METAL_DATA", self.config);
        setInterval(function() {
            self.sendSocketNotification("GET_METAL_DATA", self.config);
        }, nextLoad);
    },

    socketNotificationReceived: function(notification, payload) {
        if (notification === "METAL_DATA_RESULT") {
            this.preciousData = payload;
            this.updateDom(); // Full re-render only on data update
        }
    }
});
