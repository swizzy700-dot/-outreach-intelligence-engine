function createMailer(provider = "mock", options = {}) {
    if (provider === "smtp") {
        return createSmtpMailer(options);
    }
    if (provider === "sendgrid") {
        return createSendGridMailer(options);
    }
    return createMockMailer();
}
function createMockMailer() {
    return {
        provider: "mock",
        async send(input) {
            return {
                messageId: `mock_${stableMessageId(input.to, input.subject)}`,
            };
        },
    };
}
function createSmtpMailer(options = {}) {
    return createExternalProviderMailer("smtp", options);
}
function createSendGridMailer(options = {}) {
    return createExternalProviderMailer("sendgrid", options);
}
function createExternalProviderMailer(provider, options) {
    return {
        provider,
        async send(input) {
            if (!options.sender) {
                throw new Error(`${provider} mailer requires an injected sender.`);
            }
            return options.sender(input);
        },
    };
}
function stableMessageId(email, subject) {
    const value = `${email}:${subject}`;
    let hash = 0;
    for (let index = 0; index < value.length; index += 1) {
        hash = (hash * 31 + value.charCodeAt(index)) >>> 0;
    }
    return hash.toString(16).padStart(8, "0");
}
export { createMailer, createMockMailer, createSmtpMailer, createSendGridMailer };
