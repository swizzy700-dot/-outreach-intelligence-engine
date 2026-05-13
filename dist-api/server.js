console.log("FILE STARTED");

try {
  const express = require("express");
  console.log("EXPRESS LOADED");

  const app = express();

  app.get("/", (req, res) => {
    res.send("OK");
  });

  app.listen(4000, "0.0.0.0", () => {
    console.log("SERVER RUNNING ON 4000");
  });

  console.log("LISTEN CALLED");
} catch (err) {
  console.error("CRASH:", err);
}