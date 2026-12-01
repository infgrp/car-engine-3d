import "./styles.css";
import { startApp } from "./core/app";
import { inline4 } from "./models/inline4";
import { single } from "./models/single";
import { twoStroke } from "./models/twoStroke";

startApp([single, twoStroke, inline4]);
