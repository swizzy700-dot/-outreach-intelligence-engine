export const templateVariationEngine = {
  greetings: [
    "Hi",
    "Hello",
    "Good day",
  ],

  closings: [
    "Best regards",
    "Kind regards",
    "Sincerely",
  ],

  randomGreeting() {
    return this.greetings[
      Math.floor(
        Math.random() * this.greetings.length
      )
    ];
  },

  randomClosing() {
    return this.closings[
      Math.floor(
        Math.random() * this.closings.length
      )
    ];
  },
};