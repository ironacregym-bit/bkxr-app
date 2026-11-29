import { eveChannel } from "eve/channels/eve";
import { localDev } from "eve/channels/auth";

export default eveChannel({
  auth: process.env.ENAIBLE_EVE_LOCAL_DEV === "true" ? [localDev()] : [],
});
