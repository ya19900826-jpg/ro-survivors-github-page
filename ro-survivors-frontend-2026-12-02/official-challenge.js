import {challenge} from "./cloud-challenge.js";

// Called directly by the same-origin login document. No postMessage API for
// the game. Remove this document before showing the verification code input.
window.loginChallenge = (siteKey, action, cData) =>
  challenge(siteKey, action, document.querySelector("#status"), new AbortController().signal, cData);
