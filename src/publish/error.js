/** Something the author has to change before this post can be published. */
export class PostError extends Error {
  constructor(message) {
    super(message);
    this.name = "PostError";
  }
}
