#include <windows.h>
#include <UserConsentVerifierInterop.h>
#include <winrt/Windows.Foundation.h>
#include <winrt/Windows.Security.Credentials.UI.h>
#include <cstdio>

using namespace winrt;
using namespace Windows::Foundation;
using namespace Windows::Security::Credentials::UI;

int wmain(int argc, wchar_t** argv) {
  try {
    init_apartment(apartment_type::multi_threaded);
    auto available = UserConsentVerifier::CheckAvailabilityAsync().get();
    if (available != UserConsentVerifierAvailability::Available) return 2;
    if (argc == 2 && wcscmp(argv[1], L"--check") == 0) return 0;
    if (argc != 3) return 3;
    HWND owner = reinterpret_cast<HWND>(_wcstoui64(argv[1], nullptr, 10));
    if (!IsWindow(owner)) return 4;
    auto factory = get_activation_factory<UserConsentVerifier,IUserConsentVerifierInterop>();
    IAsyncOperation<UserConsentVerificationResult> operation{nullptr};
    hstring prompt(wcscmp(argv[2], L"id") == 0 ? L"Verifikasi akses ke VaultPull" : L"Verify access to VaultPull");
    check_hresult(factory->RequestVerificationForWindowAsync(owner,
      static_cast<HSTRING>(get_abi(prompt)), guid_of<decltype(operation)>(), put_abi(operation)));
    if (operation.get() != UserConsentVerificationResult::Verified) return 5;
    std::puts("VERIFIED");
    return 0;
  } catch (...) {return 6;}
}
