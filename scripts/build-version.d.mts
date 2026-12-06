/** `MUONHUB_BUILD_VERSION` when set (a build outside git), else `git describe`, else "unknown". */
export declare function buildVersion(): string;
/** The full commit a build comes from (`MUONHUB_BUILD_COMMIT` when set), else "main". */
export declare function buildCommit(): string;
