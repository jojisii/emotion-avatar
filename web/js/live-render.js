import { Avatar2D } from "./avatar2d.js?v=liner-1";
import { receiveStreamState } from "./live-output.js?v=camera-1";

receiveStreamState(new Avatar2D(document.querySelector("#avatar")));
