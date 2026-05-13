// REAL LEAD DISCOVERY SERVICE - CLEAN VERSION
// ============================================
import { extractEmailCandidates, selectBusinessEmailForWebsite, validateBusinessWebsiteForLead, } from "./lead-validation";
// ============================================
// OPEN WEB LEAD PROVIDER - CLEAN VERSION
// ============================================
class OpenWebLeadProvider {
    name = "Open Web";
    requiresApiKey = false;
    seenDomains = new Set();
    async search(query, location) {
        console.log(`[SEARCH] Starting search: "${query}" in "${location || 'anywhere'}"`);
        const searchQueries = this.buildSearchQueries(query, location);
        const rawResults = [];
        // STEP 1: COLLECT RAW SERP RESULTS (NO FILTERING)
        for (const searchQuery of searchQueries) {
            if (rawResults.length >= 50)
                break;
            try {
                const result = await this.searchWeb(searchQuery);
                console.log(`[SEARCH] Raw results from "${searchQuery}": ${result.length}`);
                rawResults.push(...result);
                await new Promise(resolve => setTimeout(resolve, 1000));
            }
            catch (error) {
                console.log(`[SEARCH] Search failed for "${searchQuery}": ${error.message}`);
            }
        }
        console.log(`[SEARCH] Total raw SERP results: ${rawResults.length}`);
        // STEP 2: ENTITY EXTRACTION LAYER
        const extractedLeads = this.extractEntities(rawResults, query, location);
        console.log(`[EXTRACTION] Converted ${extractedLeads.length} leads from ${rawResults.length} raw results`);
        // STEP 3: SCORING SYSTEM
        const scoredLeads = this.scoreLeads(extractedLeads);
        console.log(`[SCORING] Scored ${scoredLeads.length} leads`);
        // STEP 4: LIGHT FINAL FILTER (score > 40)
        const finalLeads = scoredLeads.filter(lead => (lead.score ?? 0) > 40);
        console.log(`[FILTER] Final leads after score threshold: ${finalLeads.length}`);
        // STEP 5: RETURN LEADS
        console.log(`[DISCOVERY] Returning ${finalLeads.length} leads successfully`);
        return finalLeads;
    }
    extractEntities(rawResults, query, location) {
        const extracted = [];
        const seenDomains = new Set();
        for (const item of rawResults) {
            try {
                const rawWebsite = item.website || item.url;
                const rawName = item.name || this.extractNameFromSnippet(item.snippet);
                const websiteValidation = validateBusinessWebsiteForLead(rawWebsite, {
                    name: rawName,
                    industry: query,
                });
                if (!websiteValidation.valid || !websiteValidation.normalizedUrl) {
                    console.log(`[EXTRACTION] ❌ Rejected ${rawWebsite || "unknown"}: ${websiteValidation.reason}`);
                    continue;
                }
                const domain = websiteValidation.hostname;
                if (!domain || seenDomains.has(domain))
                    continue;
                seenDomains.add(domain);
                // Extract structured lead data
                const lead = {
                    name: rawName,
                    website: websiteValidation.normalizedUrl,
                    address: item.address || location || 'Unknown',
                    category: this.categorizeBusiness(query, item.name || ''),
                    phone: item.phone || this.extractPhoneFromSnippet(item.snippet),
                    source: this.name
                };
                extracted.push(lead);
                console.log(`[EXTRACTION] ✓ Extracted: ${lead.name} - ${lead.website}`);
            }
            catch (error) {
                console.log(`[EXTRACTION] ❌ Failed to extract: ${error.message}`);
            }
        }
        return extracted;
    }
    scoreLeads(leads) {
        const scored = leads.map(lead => {
            let score = 0;
            // +30 has website/domain
            if (lead.website && lead.website.length > 0) {
                score += 30;
            }
            // +20 has business name
            if (lead.name && lead.name.length > 0) {
                score += 20;
            }
            // +20 category relevance
            if (lead.category && lead.category !== 'business') {
                score += 20;
            }
            // +10 directory source (lower confidence but valid)
            if (this.isDirectorySource(lead.website)) {
                score += 10;
            }
            // +20 strong snippet business signals
            if (this.hasBusinessSignals(lead.name, lead.category)) {
                score += 20;
            }
            return { ...lead, score };
        });
        // Log scoring breakdown
        const highScore = scored.filter(l => l.score > 40).length;
        const mediumScore = scored.filter(l => l.score > 20 && l.score <= 40).length;
        const lowScore = scored.filter(l => l.score <= 20).length;
        console.log(`[SCORING] High (>40): ${highScore}, Medium (20-40): ${mediumScore}, Low (<=20): ${lowScore}`);
        return scored;
    }
    extractNameFromSnippet(snippet) {
        if (!snippet)
            return 'Unknown Business';
        const words = snippet.split(' ').slice(0, 3);
        return words.join(' ') || 'Unknown Business';
    }
    extractPhoneFromSnippet(snippet) {
        if (!snippet)
            return undefined;
        const phoneMatch = snippet.match(/(\+?1?[-.\s]?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4})/);
        return phoneMatch ? phoneMatch[1] : undefined;
    }
    isDirectorySource(url) {
        const domain = new URL(url).hostname.toLowerCase();
        const directoryDomains = ['yelp.com', 'yellowpages.com', 'angieslist.com', 'houzz.com'];
        return directoryDomains.some(d => domain.includes(d));
    }
    hasBusinessSignals(name, category) {
        const businessKeywords = ['inc', 'llc', 'company', 'services', 'business', 'corp'];
        const nameLower = name.toLowerCase();
        const categoryLower = category.toLowerCase();
        return businessKeywords.some(kw => nameLower.includes(kw) || categoryLower.includes(kw));
    }
    buildSearchQueries(query, location) {
        const queries = [];
        const baseQuery = location ? `${query} ${location}` : query;
        queries.push(`${baseQuery} business`);
        queries.push(`${baseQuery} services`);
        queries.push(`${baseQuery} company`);
        queries.push(`${query} near ${location || 'me'}`);
        return queries;
    }
    async searchWeb(query) {
        console.log(`[OPEN WEB] Performing real web search for: "${query}"`);
        const primaryProvider = 'duckduckgo';
        try {
            const primaryResults = await this.searchWithProvider(primaryProvider, query);
            if (primaryResults.length > 0) {
                console.log(`[OPEN WEB] ✅ PRIMARY_SUCCESS: ${primaryProvider} found ${primaryResults.length} results`);
                return primaryResults;
            }
            console.log(`[OPEN WEB] ⚠️ PRIMARY_FAILED: ${primaryProvider} returned ${primaryResults.length} results, using retry strategy`);
            const retryResults = await this.searchWithRetry(primaryProvider, query);
            if (retryResults.length > 0) {
                console.log(`[OPEN WEB] ✅ RETRY_SUCCESS: Found ${retryResults.length} results after retry`);
                return retryResults;
            }
            console.log(`[OPEN WEB] ❌ ALL_RETRIES_EXHAUSTED: No results from any provider`);
            return [];
        }
        catch (error) {
            console.log(`[OPEN WEB] ❌ SEARCH_ERROR: ${error.message}`);
            return [];
        }
    }
    async searchWithRetry(provider, query, maxRetries = 3) {
        const providers = ['duckduckgo', 'bing', 'brave'];
        let lastError = null;
        for (let attempt = 0; attempt < maxRetries; attempt++) {
            const currentProvider = providers[(providers.indexOf(provider) + attempt) % providers.length];
            try {
                console.log(`[ANTI-BLOCKING] Attempt ${attempt + 1}/${maxRetries} with ${currentProvider}`);
                const jitter = Math.random() * 2000;
                await new Promise(resolve => setTimeout(resolve, jitter));
                const results = await this.searchWithProvider(currentProvider, query);
                if (results.length > 0) {
                    console.log(`[ANTI-BLOCKING] ✅ SUCCESS: ${currentProvider} returned ${results.length} results`);
                    return results;
                }
                lastError = `No results from ${currentProvider}`;
                console.log(`[ANTI-BLOCKING] ⚠️ NO_RESULTS: ${currentProvider}, trying next provider`);
            }
            catch (error) {
                lastError = error;
                console.log(`[ANTI-BLOCKING] ❌ ERROR: ${currentProvider} - ${error.message}`);
                const backoff = Math.min(10000, Math.pow(2, attempt) * 1000);
                console.log(`[ANTI-BLOCKING] Waiting ${backoff}ms before retry...`);
                await new Promise(resolve => setTimeout(resolve, backoff));
            }
        }
        console.log(`[ANTI-BLOCKING] ❌ ALL_RETRIES_EXHAUSTED: ${lastError}`);
        return [];
    }
    async searchWithProvider(provider, query) {
        const serpResult = await this.fetchAndAnalyzeSERP(provider, query);
        if (serpResult.pageType === 'BLOCK_PAGE' || serpResult.pageType === 'JS_SHELL') {
            console.log(`[SERP] ${provider} blocked or requires JS, trying alternative`);
            return [];
        }
        if (serpResult.pageType === 'EMPTY') {
            console.log(`[SERP] ${provider} returned empty results`);
            return [];
        }
        const results = await this.parseWithMultiStrategy(serpResult.html, provider, query);
        console.log(`[SERP] ${provider} parsed ${results.length} results using multi-strategy`);
        return results;
    }
    async fetchAndAnalyzeSERP(provider, query) {
        const headers = this.getRotatedHeaders();
        try {
            let searchUrl;
            switch (provider) {
                case 'duckduckgo':
                    searchUrl = `https://duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
                    break;
                case 'bing':
                    searchUrl = `https://www.bing.com/search?q=${encodeURIComponent(query)}&form=QBLH`;
                    break;
                case 'brave':
                    searchUrl = `https://search.brave.com/search?q=${encodeURIComponent(query)}&source=web`;
                    break;
                default:
                    searchUrl = `https://duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
                    break;
            }
            const response = await fetch(searchUrl, {
                headers,
                signal: AbortSignal.timeout(15000)
            });
            if (!response.ok) {
                throw new Error(`HTTP ${response.status}: ${response.statusText}`);
            }
            const html = await response.text();
            const pageType = this.analyzeSERPPage(html);
            return { html, pageType };
        }
        catch (error) {
            console.log(`[SERP] ${provider} fetch error: ${error.message}`);
            return { html: '', pageType: 'ERROR' };
        }
    }
    getRotatedHeaders() {
        const userAgents = [
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
        ];
        const selectedAgent = userAgents[Math.floor(Math.random() * userAgents.length)];
        return {
            'User-Agent': selectedAgent,
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.5',
            'Accept-Encoding': 'gzip, deflate, br',
            'Cache-Control': 'no-cache',
            'Pragma': 'no-cache',
            'Sec-Fetch-Dest': 'document',
            'Sec-Fetch-Mode': 'navigate',
            'Sec-Fetch-Site': 'same-origin',
            'DNT': '1',
            'Connection': 'keep-alive',
            'Upgrade-Insecure-Requests': '1'
        };
    }
    analyzeSERPPage(html) {
        if (html.includes('captcha') || html.includes('robot') || html.includes('blocked')) {
            return 'BLOCK_PAGE';
        }
        if (html.length < 500 || (html.includes('<script') && !html.includes('<title'))) {
            return 'JS_SHELL';
        }
        if (html.includes('<a href') || html.includes('<h2>') || html.includes('<title>')) {
            return 'VALID_SERP';
        }
        return 'EMPTY';
    }
    async parseWithMultiStrategy(html, provider, query) {
        const results = [];
        const jsonLdResults = this.extractJSONLD(html);
        if (jsonLdResults.length > 0) {
            console.log(`[SERP] JSON-LD strategy found ${jsonLdResults.length} results`);
            results.push(...jsonLdResults);
        }
        const serpResults = this.extractSERPSpecific(html, provider);
        if (serpResults.length > 0) {
            console.log(`[SERP] ${provider}-specific strategy found ${serpResults.length} results`);
            results.push(...serpResults);
        }
        const genericResults = this.extractGenericLinks(html);
        if (genericResults.length > 0) {
            console.log(`[SERP] Generic link strategy found ${genericResults.length} results`);
            results.push(...genericResults);
        }
        const regexResults = this.extractWithRegex(html);
        if (regexResults.length > 0) {
            console.log(`[SERP] Regex fallback found ${regexResults.length} results`);
            results.push(...regexResults);
        }
        const filteredResults = this.filterAndDeduplicateSerpResults(results);
        console.log(`[SERP] Candidate filtering kept ${filteredResults.length}/${results.length} external business URLs`);
        return filteredResults;
    }
    extractJSONLD(html) {
        const results = [];
        const jsonLdMatches = html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>(.*?)<\/script>/gis);
        for (const jsonLdMatch of jsonLdMatches) {
            try {
                const jsonLd = JSON.parse(jsonLdMatch[1]);
                const entities = Array.isArray(jsonLd)
                    ? jsonLd
                    : Array.isArray(jsonLd.mainEntityOfPage)
                        ? jsonLd.mainEntityOfPage
                        : Array.isArray(jsonLd.itemListElement)
                            ? jsonLd.itemListElement
                            : [];
                if (entities.length > 0) {
                    for (const rawEntity of entities) {
                        const entity = rawEntity.item || rawEntity;
                        if (entity.name && entity.url) {
                            results.push({
                                name: entity.name,
                                url: entity.url,
                                website: entity.url,
                                address: '',
                                category: '',
                                phone: ''
                            });
                        }
                    }
                }
            }
            catch (error) {
                console.log(`[SERP] JSON-LD parse error: ${error.message}`);
            }
        }
        return results;
    }
    extractSERPSpecific(html, provider) {
        const results = [];
        if (provider === 'duckduckgo') {
            const duckResults = this.extractDuckDuckGoResults(html);
            if (duckResults.length > 0) {
                console.log(`[SERP] DuckDuckGo-specific parsing found ${duckResults.length} results`);
                results.push(...duckResults);
            }
        }
        else if (provider === 'bing') {
            const bingResults = this.extractBingResults(html);
            if (bingResults.length > 0) {
                console.log(`[SERP] Bing-specific parsing found ${bingResults.length} results`);
                results.push(...bingResults);
            }
        }
        else if (provider === 'brave') {
            const braveResults = this.extractBraveResults(html);
            if (braveResults.length > 0) {
                console.log(`[SERP] Brave-specific parsing found ${braveResults.length} results`);
                results.push(...braveResults);
            }
        }
        return results;
    }
    extractDuckDuckGoResults(html) {
        const results = [];
        const anchors = this.extractAnchors(html);
        for (const anchor of anchors) {
            const isResultAnchor = /\bresult__a\b|\bresult-link\b|\bresult__title\b/i.test(anchor.className) ||
                /\buddg=/.test(anchor.href);
            if (!isResultAnchor) {
                continue;
            }
            const url = this.normalizeSerpUrl(anchor.href);
            const name = anchor.text || anchor.ariaLabel || this.hostnameLabel(url);
            if (url && name) {
                results.push({
                    name,
                    url,
                    website: url,
                    address: '',
                    category: '',
                    phone: ''
                });
            }
        }
        return results;
    }
    extractBingResults(html) {
        const results = [];
        const resultBlocks = html.matchAll(/<li\b[^>]*class=["'][^"']*\bb_algo\b[^"']*["'][^>]*>[\s\S]*?<\/li>/gi);
        for (const blockMatch of resultBlocks) {
            const anchor = this.extractAnchors(blockMatch[0])[0];
            if (!anchor) {
                continue;
            }
            const url = this.normalizeSerpUrl(anchor.href);
            const name = anchor.text || anchor.ariaLabel || this.hostnameLabel(url);
            if (url && name) {
                results.push({
                    name,
                    url,
                    website: url,
                    address: '',
                    category: '',
                    phone: ''
                });
            }
        }
        return results;
    }
    extractBraveResults(html) {
        const results = [];
        const anchors = this.extractAnchors(html);
        for (const anchor of anchors) {
            const isResultAnchor = /\bresult\b|\bsnippet-title\b|\bweb-result\b/i.test(anchor.className) ||
                anchor.href.includes("/a/redirect?");
            if (!isResultAnchor) {
                continue;
            }
            const url = this.normalizeSerpUrl(anchor.href);
            const name = anchor.text || anchor.ariaLabel || this.hostnameLabel(url);
            if (url && name) {
                results.push({
                    name,
                    url,
                    website: url,
                    address: '',
                    category: '',
                    phone: ''
                });
            }
        }
        return results;
    }
    extractGenericLinks(html) {
        const results = [];
        const anchors = this.extractAnchors(html);
        for (const anchor of anchors) {
            const url = this.normalizeSerpUrl(anchor.href);
            const name = anchor.text || anchor.ariaLabel || this.hostnameLabel(url);
            if (url && name) {
                results.push({
                    name,
                    url,
                    website: url,
                    address: '',
                    category: '',
                    phone: ''
                });
            }
        }
        return results;
    }
    extractWithRegex(html) {
        const results = [];
        const decodedHtml = this.decodeHtml(html);
        const urlRegex = /https?:\/\/[^\s"')<>]+/g;
        const matches = decodedHtml.matchAll(urlRegex);
        if (matches) {
            for (const match of matches) {
                const url = this.normalizeSerpUrl(match[0]);
                if (!url) {
                    continue;
                }
                results.push({
                    name: this.hostnameLabel(url),
                    url,
                    website: url,
                    address: '',
                    category: '',
                    phone: ''
                });
            }
        }
        return results;
    }
    filterAndDeduplicateSerpResults(results) {
        const filtered = [];
        const seenDomains = new Set();
        for (const result of results) {
            const normalizedUrl = this.normalizeSerpUrl(result.website || result.url);
            if (!normalizedUrl) {
                continue;
            }
            const validation = validateBusinessWebsiteForLead(normalizedUrl, {
                name: result.name,
            });
            if (!validation.valid || !validation.normalizedUrl) {
                console.log(`[SERP FILTER] ❌ REJECTED: ${normalizedUrl} - ${validation.reason}`);
                continue;
            }
            const domainKey = validation.rootDomain || validation.hostname;
            if (!domainKey || seenDomains.has(domainKey)) {
                continue;
            }
            seenDomains.add(domainKey);
            filtered.push({
                ...result,
                name: result.name || this.hostnameLabel(validation.normalizedUrl),
                url: validation.normalizedUrl,
                website: validation.normalizedUrl,
            });
            console.log(`[SERP FILTER] ✅ ACCEPTED: ${validation.normalizedUrl}`);
        }
        return filtered;
    }
    extractAnchors(html) {
        const anchors = [];
        const anchorRegex = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
        for (const match of html.matchAll(anchorRegex)) {
            const attributes = match[1] ?? "";
            const href = this.getHtmlAttribute(attributes, "href");
            if (!href) {
                continue;
            }
            anchors.push({
                href,
                text: this.stripHtml(match[2] ?? ""),
                className: this.getHtmlAttribute(attributes, "class"),
                rel: this.getHtmlAttribute(attributes, "rel"),
                ariaLabel: this.getHtmlAttribute(attributes, "aria-label"),
            });
        }
        return anchors;
    }
    getHtmlAttribute(attributes, name) {
        const pattern = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i");
        const match = attributes.match(pattern);
        return this.decodeHtml(match?.[1] ?? match?.[2] ?? match?.[3] ?? "").trim();
    }
    normalizeSerpUrl(value) {
        const decodedValue = this.safeDecodeURIComponent(this.decodeHtml(value))
            .trim()
            .replace(/^["']|["']$/g, "");
        if (!decodedValue || decodedValue.startsWith("#") || decodedValue.startsWith("mailto:")) {
            return null;
        }
        try {
            const parsed = new URL(decodedValue, "https://search.local");
            const redirectTarget = this.extractRedirectTarget(parsed);
            let candidate = redirectTarget
                ? this.safeDecodeURIComponent(redirectTarget)
                : decodedValue;
            if (candidate.startsWith("//")) {
                candidate = `https:${candidate}`;
            }
            if (!/^https?:\/\//i.test(candidate)) {
                return null;
            }
            const url = new URL(candidate);
            const nestedRedirectTarget = this.extractRedirectTarget(url);
            if (this.isSearchInfrastructureHost(url.hostname) && nestedRedirectTarget) {
                return this.normalizeSerpUrl(nestedRedirectTarget);
            }
            url.hash = "";
            return url.toString();
        }
        catch {
            return null;
        }
    }
    extractRedirectTarget(url) {
        const directParams = ["uddg", "url", "q", "r", "target", "to"];
        for (const param of directParams) {
            const value = url.searchParams.get(param);
            if (value && /^https?:\/\//i.test(this.safeDecodeURIComponent(value))) {
                return value;
            }
        }
        const bingEncodedUrl = url.searchParams.get("u");
        if (bingEncodedUrl) {
            const decoded = this.decodeBingUrlParam(bingEncodedUrl);
            if (decoded) {
                return decoded;
            }
            if (/^https?:\/\//i.test(this.safeDecodeURIComponent(bingEncodedUrl))) {
                return bingEncodedUrl;
            }
        }
        return null;
    }
    decodeBingUrlParam(value) {
        const decodedValue = this.safeDecodeURIComponent(value);
        const base64UrlValue = decodedValue.startsWith("a1")
            ? decodedValue.slice(2)
            : decodedValue;
        try {
            const decoded = Buffer.from(base64UrlValue, "base64url").toString("utf8");
            return /^https?:\/\//i.test(decoded) ? decoded : null;
        }
        catch {
            return null;
        }
    }
    isSearchInfrastructureHost(hostname) {
        const normalizedHostname = hostname.replace(/^www\./, "").toLowerCase();
        const blockedHosts = [
            "duckduckgo.com",
            "bing.com",
            "google.com",
            "brave.com",
            "search.brave.com",
            "yahoo.com",
        ];
        return blockedHosts.some((host) => normalizedHostname === host || normalizedHostname.endsWith(`.${host}`));
    }
    hostnameLabel(url) {
        if (!url) {
            return "Unknown Business";
        }
        try {
            return new URL(url).hostname.replace(/^www\./, "");
        }
        catch {
            return "Unknown Business";
        }
    }
    stripHtml(value) {
        return this.decodeHtml(value)
            .replace(/<[^>]*>/g, " ")
            .replace(/\s+/g, " ")
            .trim();
    }
    decodeHtml(value) {
        return value
            .replace(/&amp;/gi, "&")
            .replace(/&quot;/gi, "\"")
            .replace(/&#39;/g, "'")
            .replace(/&lt;/gi, "<")
            .replace(/&gt;/gi, ">")
            .replace(/&nbsp;/gi, " ");
    }
    safeDecodeURIComponent(value) {
        try {
            return decodeURIComponent(value);
        }
        catch {
            return value;
        }
    }
    extractDomain(url) {
        try {
            return new URL(url).hostname.toLowerCase();
        }
        catch {
            return null;
        }
    }
    isBusinessWebsite(url, name) {
        const validation = validateBusinessWebsiteForLead(url, { name });
        if (!validation.valid) {
            console.log(`[BUSINESS FILTER] ❌ REJECTED: ${url} - ${validation.reason}`);
            return false;
        }
        console.log(`[BUSINESS FILTER] ✅ ACCEPTED: ${validation.hostname} - ${validation.reason}`);
        return true;
    }
    categorizeBusiness(query, businessName) {
        const queryLower = query.toLowerCase();
        const nameLower = businessName.toLowerCase();
        if (queryLower.includes('plumbing') || nameLower.includes('plumbing'))
            return 'plumbing';
        if (queryLower.includes('dentist') || nameLower.includes('dental'))
            return 'dentist';
        if (queryLower.includes('restaurant') || nameLower.includes('restaurant') || nameLower.includes('food'))
            return 'restaurant';
        if (queryLower.includes('electrician') || nameLower.includes('electrical'))
            return 'electrician';
        if (queryLower.includes('landscaping') || nameLower.includes('landscape'))
            return 'landscaping';
        if (queryLower.includes('cleaning') || nameLower.includes('clean'))
            return 'cleaning';
        if (queryLower.includes('hvac') || nameLower.includes('heating'))
            return 'hvac';
        if (queryLower.includes('roofing') || nameLower.includes('roof'))
            return 'roofing';
        if (queryLower.includes('painting') || nameLower.includes('paint'))
            return 'painting';
        if (queryLower.includes('carpentry') || nameLower.includes('carpenter'))
            return 'carpentry';
        if (queryLower.includes('flooring') || nameLower.includes('floor'))
            return 'flooring';
        return 'business';
    }
    async extractContactEmailEnhanced(website) {
        console.log(`[EMAIL SCAN] Starting enhanced email extraction for ${website}`);
        const websiteValidation = validateBusinessWebsiteForLead(website);
        if (!websiteValidation.valid || !websiteValidation.normalizedUrl) {
            console.log(`[EMAIL SCAN] ❌ Invalid website: ${websiteValidation.reason}`);
            return null;
        }
        const homepageEmails = await this.extractContactEmails(websiteValidation.normalizedUrl);
        const homepageSelection = selectBusinessEmailForWebsite(homepageEmails, websiteValidation.normalizedUrl);
        if (homepageSelection.email) {
            console.log(`[EMAIL VALIDATED] ✅ ACCEPTED: ${homepageSelection.email} - Domain-matched business email`);
            return homepageSelection.email;
        }
        homepageSelection.rejected.forEach((rejection) => {
            console.log(`[EMAIL FILTER] ❌ REJECTED: ${rejection.email} - ${rejection.reason}`);
        });
        const contactPages = [
            '/contact',
            '/contact-us',
            '/about',
            '/about-us',
            '/team',
            '/staff',
            '/services',
            '/reach-us',
            '/get-in-touch'
        ];
        const baseUrl = new URL(websiteValidation.normalizedUrl).origin;
        for (const page of contactPages) {
            try {
                const contactUrl = baseUrl + page;
                console.log(`[EMAIL SCAN] Checking ${contactUrl}`);
                const contactEmails = await this.extractContactEmails(contactUrl);
                const contactSelection = selectBusinessEmailForWebsite(contactEmails, websiteValidation.normalizedUrl);
                if (contactSelection.email) {
                    console.log(`[EMAIL FOUND] ${contactSelection.email} on ${page}`);
                    return contactSelection.email;
                }
                contactSelection.rejected.forEach((rejection) => {
                    console.log(`[EMAIL FILTER] ❌ REJECTED: ${rejection.email} - ${rejection.reason}`);
                });
                await new Promise(resolve => setTimeout(resolve, 500));
            }
            catch (error) {
                console.log(`[EMAIL SCAN] Failed to check ${page}: ${error.message}`);
            }
        }
        console.log(`[EMAIL SCAN] No email found after scanning ${contactPages.length + 1} pages`);
        return null;
    }
    async extractContactEmails(url) {
        try {
            const response = await fetch(url, {
                headers: this.getRotatedHeaders(),
                signal: AbortSignal.timeout(10000)
            });
            if (!response.ok) {
                throw new Error(`HTTP ${response.status}: ${response.statusText}`);
            }
            const html = await response.text();
            return extractEmailCandidates(html);
        }
        catch (error) {
            console.log(`[EMAIL EXTRACTION] Error: ${error.message}`);
            return [];
        }
    }
}
// ============================================
// DISCOVER REAL LEADS FUNCTION
// ============================================
export async function discoverRealLeads(target) {
    const country = typeof target.country === "string" ? target.country.trim() : "";
    const city = typeof target.city === "string" ? target.city.trim() : undefined;
    const industries = Array.isArray(target.industries)
        ? target.industries.map((industry) => industry.trim()).filter(Boolean)
        : [];
    console.log(`[DISCOVERY] ===== LEAD DISCOVERY STARTED =====`);
    console.log(`[TARGET] country=${country || "not selected"}`);
    if (city) {
        console.log(`[TARGET] city=${city}`);
    }
    console.log(`[TARGET] industries=${industries.join(', ') || "not selected"}`);
    if (!country || industries.length === 0) {
        console.log(`[DISCOVERY] Missing country or industries; returning zero leads`);
        return [];
    }
    const provider = new OpenWebLeadProvider();
    console.log(`[DISCOVERY] Using provider: ${provider.name}`);
    const leads = [];
    const seenDomains = new Set();
    for (const industry of industries) {
        console.log(`[DISCOVERY] Searching for industry: ${industry}`);
        try {
            const industryListings = await provider.search(industry, city);
            for (const listing of industryListings) {
                const validation = validateBusinessWebsiteForLead(listing.website, {
                    name: listing.name,
                    industry,
                });
                if (!validation.valid || !validation.normalizedUrl || !validation.hostname) {
                    console.log(`[DISCOVERY] ✗ Rejected ${listing.website}: ${validation.reason}`);
                    continue;
                }
                const domain = validation.hostname;
                if (seenDomains.has(domain))
                    continue;
                seenDomains.add(domain);
                if (provider.isBusinessWebsite(validation.normalizedUrl, listing.name)) {
                    leads.push({
                        id: `${listing.name}-${Date.now()}`,
                        url: validation.normalizedUrl,
                        website: validation.normalizedUrl,
                        companyName: listing.name,
                        industry: industry,
                        address: listing.address || `${city || 'Unknown'}, ${country}`,
                        category: listing.category,
                        phone: listing.phone
                    });
                    console.log(`[DISCOVERY] ✓ Found: ${listing.name} - ${validation.normalizedUrl}`);
                }
            }
            await new Promise(resolve => setTimeout(resolve, 1000));
        }
        catch (error) {
            console.log(`[DISCOVERY] ERROR searching for ${industry}: ${error.message}`);
        }
    }
    const limit = Math.max(0, target.maxLeads || 10);
    console.log(`[DISCOVERY] Returning ${Math.min(leads.length, limit)} leads`);
    return leads.slice(0, limit);
}
// ============================================
// GOOGLE LEAD PROVIDER
// ============================================
class GoogleLeadProvider {
    name = "Google";
    requiresApiKey = true;
    async search(query, location) {
        console.log(`[GOOGLE] Searching: "${query}" in "${location || 'anywhere'}"`);
        // Google Places API implementation would go here
        return [];
    }
}
// ============================================
// PROVIDER SELECTION
// ============================================
function getLeadProvider() {
    const providerMode = process.env.LEAD_PROVIDER_MODE || 'openweb';
    switch (providerMode.toLowerCase()) {
        case 'google':
        case 'google-places':
            return new GoogleLeadProvider();
        case 'openweb':
        case 'open-web':
        default:
            return new OpenWebLeadProvider();
    }
}
