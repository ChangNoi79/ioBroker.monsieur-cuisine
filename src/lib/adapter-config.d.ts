// This file extends the AdapterConfig type from "@iobroker/types"

// Augment the globally declared type ioBroker.AdapterConfig
declare global {
    namespace ioBroker {
        interface AdapterConfig {
            /** Country code for the Lidl login page, e.g. DE */
            country: string;
            /** Language for the login page and recipe texts, e.g. de-DE */
            language: string;
            /** Store the last raw frame in debug.lastFrame */
            debugFrames: boolean;
        }
    }
}

// this is required so the above AdapterConfig is found by TypeScript / type checking
export {};
