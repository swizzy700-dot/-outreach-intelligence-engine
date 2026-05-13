export function calculateLeadScore(report) {
    let score = 100;
    if (report.performance < 50)
        score += 10;
    if (report.seo < 50)
        score += 15;
    if (report.accessibility < 50)
        score += 10;
    if (report.issues?.length > 5)
        score += 20;
    return Math.min(score, 100);
}
