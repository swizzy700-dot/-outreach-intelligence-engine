export function generateQueries(config) {
    const queries = [];
    for (const industry of config.industries) {
        for (const keyword of config.keywords) {
            const query = `${industry} ${keyword} in ${config.country}`;
            queries.push(query);
        }
    }
    return queries;
}
