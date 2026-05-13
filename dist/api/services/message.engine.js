// 🧠 helper: controlled subject system (not random spam)
function pickSubject(company) {
    const subjects = [
        `Quick insight about ${company}`,
        `Improvement opportunity for ${company}`,
        `Website performance observation`,
        `Small idea to improve your site`,
    ];
    return subjects[Math.floor(Math.random() * subjects.length)];
}
export function generateMessage(input) {
    const company = input.companyName || "there";
    const industry = input.industry || "your business";
    const issue = input.issue || "website performance";
    const report = input.report;
    // 🧠 decide tone based on intelligence depth
    let tone = "professional";
    if (report?.outreachAngle?.includes("SEO")) {
        tone = "advisory";
    }
    else if (report?.weaknesses && report.weaknesses.length > 2) {
        tone = "neutral";
    }
    // 🧠 INSIGHT SECTION (report-driven or fallback)
    const insightSection = report
        ? `
🔎 Insight:
${report.summary}

📉 Key Observations:
- ${report.weaknesses.join("\n- ")}

📈 Opportunities:
- ${report.opportunities.join("\n- ")}
    `.trim()
        : `
🔎 Insight:
We noticed your ${industry} website may have areas affecting ${issue}.
    `.trim();
    // 🧠 RECOMMENDATION SECTION
    const recommendationSection = report?.outreachAngle
        ? `📌 Recommendation:
${report.outreachAngle}`
        : `📌 Recommendation:
Small improvements in performance and structure can increase engagement and conversions.`;
    // 🌐 ALWAYS INCLUDE YOUR WEBSITE
    const footer = `
---
Learn more: ${process.env.COMPANY_WEBSITE || "https://yourwebsite.com"}
`;
    // 🧠 SUBJECT
    const subject = pickSubject(company);
    // 🧠 BODY
    const body = `
Hi ${company},

I was reviewing your ${industry} website and noticed a few insights worth highlighting.

${insightSection}

${recommendationSection}

🚀 If helpful:
I can share a quick breakdown of what we found and what can be improved.

Best regards,
${process.env.COMPANY_NAME || "Your Outreach System"}

${footer}
  `.trim();
    return {
        subject,
        body,
        tone,
        reason: report
            ? `Generated using full report intelligence (weaknesses: ${report.weaknesses.length})`
            : `Generated using basic input fallback (no report provided)`,
        confidence: report ? 0.95 : 0.75,
    };
}
