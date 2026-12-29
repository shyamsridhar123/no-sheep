// The local verifier checks this production body with the //% annotations enabled.
// Each slot corresponds to one pinned obligation. Only 1 denotes a proved result.
pub fn permits(level: u8, blocked: bool, reviewed: bool, required: usize, results: &[u8]) -> bool
//% ensures allowed == (
//%     !blocked && 1 <= level <= 4 && (level >= 3 ==> reviewed)
//%     && (level == 4 <==> required > 0)
//%     && results.len() == required
//%     && forall|j: int| 0 <= j < results.len() ==> results[j] == 1
//% )
{
    if blocked || !(1..=4).contains(&level) || (level >= 3 && !reviewed) {
        return false;
    }
    if (level == 4) != (required > 0) || results.len() != required {
        return false;
    }
    let mut i = 0;
    while i < results.len()
    //% invariant
    //%     0 <= i <= results.len(),
    //%     forall|j: int| 0 <= j < i ==> results[j] == 1,
    //% decreases results.len() - i
    {
        if results[i] != 1 {
            return false;
        }
        i += 1;
    }
    true
}
