import { Avatar2D, CHARACTERS_2D } from "./avatar2d.js?v=liner-1";

export function setupAvatar() {
  const select = document.querySelector("#character");
  for (const { id, name } of Object.values(CHARACTERS_2D)) {
    select.add(new Option(name, id));
  }
  const avatar = new Avatar2D(document.querySelector("#avatar"), select.value);
  select.addEventListener("change", () => avatar.setCharacter(select.value));
  return avatar;
}
