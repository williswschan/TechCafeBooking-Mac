// TechCafe Booking - New Version - Main JavaScript

console.log('🚀 TechCafe Booking - New Version loaded');

// Device ID management
let currentDeviceId = null;

function getOrCreateDeviceId() {
    if (!currentDeviceId) {
        currentDeviceId = localStorage.getItem('deviceId');
        if (!currentDeviceId) {
            const timestamp = Date.now();
            const random = Math.random().toString(36).substr(2, 9);
            const userAgent = navigator.userAgent.substr(0, 50);
            currentDeviceId = 'device_' + timestamp + '_' + random + '_' + btoa(userAgent).substr(0, 10);
            localStorage.setItem('deviceId', currentDeviceId);
        }
    }
    return currentDeviceId;
}

// WebSocket connection
let socket = null;
let isConnected = false;

// Mode tracking variables
let kioskMode = false;
let adminMode = false;

// Height tracking variables
let legendHeight = 0;
let dateSelectorHeight = 0;
let lunchBreakHeight = 0;
let sectionHeadersHeight = 0;
let availableHeight = 0;
let bookingGridHeight = 0;

// Content heights within booking grid
let morningSlotsHeaderHeight = 0;
let lunchBreakContentHeight = 0;
let afternoonSlotsHeaderHeight = 0;

// Initialize the application
// Access token management
let accessToken = null;

async function initializeAccessToken() {
    // Check URL for token parameter
    const urlParams = new URLSearchParams(window.location.search);
    const tokenFromUrl = urlParams.get('token');
    
    if (tokenFromUrl) {
        // Validate token with backend
        await validateAndStoreToken(tokenFromUrl);
        
        // Clean URL after validation
        const cleanUrl = window.location.pathname;
        window.history.replaceState({}, '', cleanUrl);
    } else {
        // Check if token exists in sessionStorage
        const storedToken = sessionStorage.getItem('accessToken');
        if (storedToken) {
            accessToken = storedToken;
            console.log('✅ Access token loaded from session');
        }
    }
}

async function validateAndStoreToken(token) {
    try {
        const response = await fetch('/api/verify-access-token', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ token: token })
        });
        
        const result = await response.json();
        
        if (result.success) {
            accessToken = token;
            sessionStorage.setItem('accessToken', token);
            console.log('✅ Access token validated and stored');
        } else {
            console.log('❌ Invalid access token');
            accessToken = null;
            sessionStorage.removeItem('accessToken');
        }
    } catch (error) {
        console.error('❌ Error validating token:', error);
        accessToken = null;
    }
}

function hasAccessToken() {
    return accessToken !== null;
}

function showAccessRequiredModal() {
    const modal = document.getElementById('accessRequiredModal');
    if (modal) {
        modal.style.display = 'flex';
    }
}

function closeAccessRequiredModal() {
    const modal = document.getElementById('accessRequiredModal');
    if (modal) {
        modal.style.display = 'none';
    }
}

document.addEventListener('DOMContentLoaded', function() {
    console.log('📱 DOM loaded, initializing app...');
    
    // Add any initialization code here
    initializeApp();
    
    // Listen for viewport changes (covers orientation, resize, etc.)
    window.addEventListener('resize', function() {
        // Debounce resize events
        clearTimeout(window.resizeTimeout);
        window.resizeTimeout = setTimeout(() => {
            console.log('📱 Viewport changed, reloading bookings...');
            loadExistingBookings();
            updateTimeVisualization();
        }, 300);
    });
});

async function initializeApp() {
    console.log('✅ App initialized successfully');
    
    // Initialize access token first
    await initializeAccessToken();
    
    // Detect device type first
    detectDeviceType();
    
    // Initialize device ID
    getOrCreateDeviceId();
    
    // Initialize WebSocket connection
    initializeWebSocket();
    
    // Initialize footer animation
    initializeFooterAnimation();
    
    // Measure legend height
    measureLegendHeight();
    
    // Initialize date selector (now async to load holidays)
    await initializeDateSelector();
    
    // Note: Lunch break and section headers are content within booking grid, not fixed elements
    
    // Calculate available height
    calculateAvailableHeight();
    
    // Calculate and apply booking grid height
    calculateBookingGridHeight();
    
    // Measure content heights within booking grid
    measureBookingGridContentHeights();
    
    // Generate time slots
    generateTimeSlots();
    
    // Load existing bookings (must be after generateTimeSlots so slots exist in DOM)
    await loadExistingBookings();
    
    // Initialize booking functionality
    initializeBooking();
    
    // Initialize export hotkeys
    initializeExportHotkeys();
    
    // Start time visualization and auto-complete
    startTimeVisualization();
}

// Function to measure and store legend height
function measureLegendHeight() {
    const legendElement = document.getElementById('slotLegend');
    if (legendElement) {
        legendHeight = legendElement.offsetHeight;
        console.log(`📏 Legend height measured: ${legendHeight}px`);
    } else {
        console.warn('⚠️ Legend element not found');
    }
}

// Function to get current legend height (for future calculations)
function getLegendHeight() {
    return legendHeight;
}

function initializeFooterAnimation() {
    console.log('✅ Footer animation initialized - using simple scroll');
}

// Debug Screen Functions
function toggleDebug() {
    const debugScreen = document.getElementById('debugScreen');
    const debugToggle = document.getElementById('debugToggle');
    
    if (debugScreen.classList.contains('show')) {
        debugScreen.classList.remove('show');
        debugToggle.textContent = 'DEBUG';
    } else {
        debugScreen.classList.add('show');
        debugToggle.textContent = 'HIDE';
        updateDebugInfo();
    }
}

// Global device type variable
let globalDeviceType = 'Desktop'; // Default fallback

function detectDeviceType() {
    // Device Type Detection - Phone, Pad, Desktop (using screen width for stability)
    const screenWidth = screen.width;
    
    if (screenWidth <= 600) {
        globalDeviceType = 'Phone';
    } else if (screenWidth <= 1024) {
        globalDeviceType = 'Pad';
    } else {
        globalDeviceType = 'Desktop';
    }
    
    // Apply device class to body
    document.body.className = document.body.className.replace(/device-\w+/g, '');
    document.body.classList.add(`device-${globalDeviceType.toLowerCase()}`);
    
    console.log(`🎯 Device detected: ${globalDeviceType} (Screen: ${screenWidth}px)`);
    return globalDeviceType;
}

// WebSocket initialization
function initializeWebSocket() {
    try {
        // Initialize Socket.IO with Citrix ADC-compatible configuration (from old working version)
        socket = io({
            transports: ['websocket', 'polling'], // Try WebSocket first, fallback to polling
            upgrade: true,
            rememberUpgrade: true,
            timeout: 20000,
            forceNew: false
        });
        
        console.log('🔌 Socket.IO initialized with Citrix ADC-compatible config');
        
        socket.on('connect', function() {
            console.log('🔌 WebSocket connected');
            isConnected = true;
            socket.emit('join_booking_room');
        });
        
        socket.on('disconnect', function() {
            console.log('🔌 WebSocket disconnected');
            isConnected = false;
        });
        
        socket.on('booking_created', function(data) {
            console.log('📅 New booking received:', data);
            updateSlotAsBooked(data.slot_date, data.slot_time, data.booking, true);
            // Re-check past slot status for dot indicator (if slot is past and admin mode is on)
            recheckPastSlotIfNeeded(data.slot_date, data.slot_time);
        });
        
        socket.on('booking_deleted', function(data) {
            console.log('🗑️ Booking deleted:', data);
            // Get slot info before updating (need to find by booking_id)
            const slotElement = document.querySelector(`[data-booking-id="${data.booking_id}"]`);
            let slotDate = null;
            let slotTime = null;
            
            if (slotElement) {
                // Try to get date from the slot's parent date section
                const dateSection = slotElement.closest('.date-section');
                if (dateSection) {
                    const selectedDate = getSelectedDate();
                    slotDate = convertDateToISOFormat(selectedDate);
                }
                slotTime = slotElement.dataset.time;
            }
            
            updateSlotAsAvailable(data.booking_id);
            
            // Re-check past slot status for dot indicator (if slot is past and admin mode is on)
            if (slotDate && slotTime) {
                recheckPastSlotIfNeeded(slotDate, slotTime);
            }
        });
        
        socket.on('bookings_updated', function(data) {
            console.log('🔄 Bookings updated, reloading...');
            loadExistingBookings();
        });
        
        socket.on('connected', function(data) {
            console.log('✅ Connected to booking room:', data.message);
        });
        
        socket.on('time_update', function(data) {
            handleTimeUpdate(data);
        });
        
    } catch (error) {
        console.error('❌ WebSocket initialization failed:', error);
    }
}

// Load existing bookings from server
async function loadExistingBookings() {
    try {
        // Load bookings
        const response = await fetch('/api/bookings');
        const data = await response.json();
        
        if (data.success && data.bookings) {
            console.log('📅 Loading existing bookings:', data.bookings.length);
            
            // Get currently selected date
            const selectedDate = getSelectedDate();
            const selectedDateISO = convertDateToISOFormat(selectedDate);
            
            console.log(`📅 Filtering bookings for date: ${selectedDateISO}`);
            
            // Update slots based on existing bookings for the selected date
            data.bookings.forEach(booking => {
                if (booking.slot_date === selectedDateISO && !booking.status) {
                    // Only show bookings that are not completed
                    updateSlotAsBooked(booking.slot_date, booking.slot_time, booking);
                }
            });
            
            // After loading bookings, re-check all past slots to ensure red dots are correct
            // This is important because updateSlotAsBooked may have reset innerHTML, removing red dots
            if (adminMode) {
                const selectedDate = getSelectedDate();
                const selectedDateISO = convertDateToISOFormat(selectedDate);
                const slots = document.querySelectorAll('.time-slot.time-past');
                slots.forEach(slot => {
                    // Reset the flag so it will be re-checked
                    delete slot.dataset.pastSlotChecked;
                    // Re-check from CSV
                    checkAndUpdatePastSlot(slot, selectedDateISO);
                });
            }
        }
        
    } catch (error) {
        console.error('❌ Failed to load existing bookings:', error);
    }
}

// Kiosk Mode Toggle
function toggleKioskMode() {
    kioskMode = !kioskMode;
    const kioskBtn = document.getElementById('kioskBtn');
    
    if (kioskMode) {
        kioskBtn.classList.add('kiosk-active');
        console.log('🖥️ Kiosk mode activated');
    } else {
        kioskBtn.classList.remove('kiosk-active');
        console.log('🖥️ Kiosk mode deactivated');
    }
}

// Admin Mode Toggle
function toggleAdminMode() {
    adminMode = !adminMode;
    const adminBtn = document.getElementById('adminBtn');
    
    if (adminMode) {
        adminBtn.classList.add('admin-active');
        console.log('👤 Admin mode activated');
        
        // Reset pastSlotChecked flags so indicators can be re-checked
        document.querySelectorAll('.time-slot').forEach(slot => {
            delete slot.dataset.pastSlotChecked;
        });
    } else {
        adminBtn.classList.remove('admin-active');
        console.log('👤 Admin mode deactivated');
        
        // Remove all dot indicators when admin mode is disabled
        document.querySelectorAll('.time-slot .completed-indicator').forEach(indicator => {
            indicator.remove();
        });
    }
    
    // Reload bookings to update slot display (show/hide names)
    loadExistingBookings();
    
    // Re-check past slots when admin mode is enabled
    if (adminMode) {
        updateTimeVisualization();
    }
}

// Export CSV file for a specific date (kept for backward compatibility if needed)
async function exportCSV(dateISO) {
    try {
        const response = await fetch(`/api/export-csv/${dateISO}`);
        
        if (!response.ok) {
            const errorData = await response.json();
            console.error('❌ Error exporting CSV:', errorData.message);
            alert(`Error exporting CSV: ${errorData.message}`);
            return;
        }
        
        // Get filename from Content-Disposition header or use default
        const contentDisposition = response.headers.get('Content-Disposition');
        let filename = `bookings_${dateISO}.csv`;
        if (contentDisposition) {
            const filenameMatch = contentDisposition.match(/filename="?(.+)"?/);
            if (filenameMatch) {
                filename = filenameMatch[1];
            }
        }
        
        // Create blob and download
        const blob = await response.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.URL.revokeObjectURL(url);
        
        console.log(`✅ CSV exported: ${filename}`);
    } catch (error) {
        console.error('❌ Error exporting CSV:', error);
        alert(`Error exporting CSV: ${error.message}`);
    }
}

// Export all CSV files and bookings.json as a ZIP file
async function exportAll() {
    try {
        console.log('📦 Exporting all files...');
        const response = await fetch('/api/export-all');
        
        if (!response.ok) {
            const errorData = await response.json();
            console.error('❌ Error exporting files:', errorData.message);
            alert(`Error exporting files: ${errorData.message}`);
            return;
        }
        
        // Get filename from Content-Disposition header
        const contentDisposition = response.headers.get('Content-Disposition');
        let filename = 'techcafe_export.zip';
        if (contentDisposition) {
            const filenameMatch = contentDisposition.match(/filename="?(.+)"?/);
            if (filenameMatch) {
                filename = filenameMatch[1];
            }
        }
        
        // Create blob and download
        const blob = await response.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.URL.revokeObjectURL(url);
        
        console.log(`✅ All files exported: ${filename}`);
        alert(`✅ Export successful! Downloaded: ${filename}`);
    } catch (error) {
        console.error('❌ Error exporting files:', error);
        alert(`Error exporting files: ${error.message}`);
    }
}

// Import ZIP file and replace all corresponding files
async function importAll() {
    try {
        // Create file input element
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.zip';
        input.style.display = 'none';
        
        // Handle file selection
        input.onchange = async function(event) {
            const file = event.target.files[0];
            if (!file) {
                return;
            }
            
            // Validate file type
            if (!file.name.endsWith('.zip')) {
                alert('❌ Please select a ZIP file');
                return;
            }
            
            // Confirm before importing
            const confirmed = confirm(`⚠️ This will replace all CSV files and bookings.json with the contents of ${file.name}.\n\nAre you sure you want to continue?`);
            if (!confirmed) {
                return;
            }
            
            // Create FormData and send to backend
            const formData = new FormData();
            formData.append('file', file);
            
            console.log('📥 Importing files...');
            
            try {
                const response = await fetch('/api/import-all', {
                    method: 'POST',
                    body: formData
                });
                
                const result = await response.json();
                
                if (result.success) {
                    console.log(`✅ Files imported successfully: ${result.files_imported} file(s)`);
                    alert(`✅ Import successful! ${result.files_imported} file(s) imported.\n\nPlease refresh the page to see the updated data.`);
                    
                    // Optionally reload the page to reflect changes
                    // window.location.reload();
                } else {
                    console.error('❌ Error importing files:', result.message);
                    alert(`❌ Error importing files: ${result.message}`);
                }
            } catch (error) {
                console.error('❌ Error importing files:', error);
                alert(`Error importing files: ${error.message}`);
            }
            
            // Clean up
            document.body.removeChild(input);
        };
        
        // Trigger file picker
        document.body.appendChild(input);
        input.click();
        
    } catch (error) {
        console.error('❌ Error setting up import:', error);
        alert(`Error setting up import: ${error.message}`);
    }
}

// Initialize hotkey handlers for export and import (admin mode only)
function initializeExportHotkeys() {
    document.addEventListener('keydown', function(event) {
        // Only process if admin mode is active
        if (!adminMode) {
            return;
        }
        
        // Check for Ctrl+Shift (or Cmd+Shift on Mac)
        const isModifierPressed = (event.ctrlKey || event.metaKey) && event.shiftKey;
        
        if (isModifierPressed) {
            if (event.key === 'E' || event.key === 'e') {
                // Export all files as ZIP
                event.preventDefault();
                exportAll();
            } else if (event.key === 'I' || event.key === 'i') {
                // Import ZIP file
                event.preventDefault();
                importAll();
            }
        }
    });
}

// Show admin password modal
function showAdminModal() {
    // If already in admin mode, toggle it off
    if (adminMode) {
        toggleAdminMode();
        return;
    }
    
    // Show password modal
    const modal = document.getElementById('adminPasswordModal');
    if (modal) {
        modal.style.display = 'flex';
        console.log('🔐 Admin password modal opened');
        
        // Focus password input
        const passwordInput = document.getElementById('adminPasswordInput');
        if (passwordInput) {
            passwordInput.value = ''; // Clear any previous input
            setTimeout(() => {
                passwordInput.focus();
            }, 100);
        }
        
        // Hide any previous error messages
        const errorDiv = document.getElementById('adminPasswordError');
        if (errorDiv) {
            errorDiv.style.display = 'none';
        }
    }
}

// Confirm admin password
async function confirmAdminPassword() {
    const passwordInput = document.getElementById('adminPasswordInput');
    const errorDiv = document.getElementById('adminPasswordError');
    
    if (!passwordInput) {
        console.error('❌ Password input not found');
        return;
    }
    
    const enteredPassword = passwordInput.value;
    
    try {
        // Verify password with backend
        const response = await fetch('/api/verify-admin-password', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ password: enteredPassword })
        });
        
        const result = await response.json();
        
        if (result.success) {
            // Password is correct
            console.log('✅ Admin password correct');
            
            // Close password modal
            closeAdminPasswordModal();
            
            // Activate admin mode
            toggleAdminMode();
        } else {
            // Password is incorrect
            console.log('❌ Admin password incorrect');
            
            // Show error message
            if (errorDiv) {
                errorDiv.style.display = 'flex';
            }
            
            // Clear password input
            passwordInput.value = '';
            passwordInput.focus();
        }
    } catch (error) {
        console.error('❌ Error verifying admin password:', error);
        
        // Show error message
        if (errorDiv) {
            errorDiv.style.display = 'flex';
        }
        
        // Clear password input
        passwordInput.value = '';
        passwordInput.focus();
    }
}

// Close admin password modal
function closeAdminPasswordModal() {
    const modal = document.getElementById('adminPasswordModal');
    if (modal) {
        modal.style.display = 'none';
        console.log('📋 Admin password modal closed');
        
        // Clear password input
        const passwordInput = document.getElementById('adminPasswordInput');
        if (passwordInput) {
            passwordInput.value = '';
        }
        
        // Hide error message
        const errorDiv = document.getElementById('adminPasswordError');
        if (errorDiv) {
            errorDiv.style.display = 'none';
        }
    }
}

// Handle Enter key press in admin password input
function handleAdminPasswordKeypress(event) {
    if (event.key === 'Enter') {
        event.preventDefault();
        confirmAdminPassword();
    }
}

// Update slot as booked (called from WebSocket)
function updateSlotAsBooked(slotDate, slotTime, booking, isJustBooked = false) {
    // Get currently selected date to match slots
    const selectedDate = getSelectedDate();
    const selectedDateISO = convertDateToISOFormat(selectedDate);
    
    // Only update if the booking date matches the currently selected date
    if (slotDate !== selectedDateISO) {
        console.log(`📅 Skipping slot update - booking date (${slotDate}) doesn't match selected date (${selectedDateISO})`);
        return;
    }
    
    // Find the slot element
    const slotElement = document.querySelector(`[data-time="${slotTime}"]`);
    if (slotElement) {
        // Add booked class and remove available class
        slotElement.classList.remove('available');
        slotElement.classList.add('booked');
        
        // Check if this booking was made by the current device
        if (booking.device_id === currentDeviceId) {
            slotElement.classList.add('my-device');
        } else {
            slotElement.classList.remove('my-device');
        }
        
        // Add just-booked class if this is a new booking
        if (isJustBooked) {
            slotElement.classList.add('just-booked');
            
            // Remove the just-booked class after 5 seconds (animation duration)
            setTimeout(() => {
                slotElement.classList.remove('just-booked');
            }, 5000);
        }
        
        // Store booking data in the slot element
        slotElement.dataset.bookingId = booking.booking_id;
        slotElement.dataset.bookingDeviceId = booking.device_id;
        slotElement.dataset.kioskBook = booking.kiosk_book || 'False';
        slotElement.dataset.bookingName = booking.display_name || ''; // Store booking name
        
        // Preserve red dot indicator if it exists (will be updated by checkAndUpdatePastSlot if needed)
        const existingIndicator = slotElement.querySelector('.completed-indicator');
        
        // Update slot content based on admin mode
        if (adminMode) {
            // In admin mode: show booking name (or "Booked" if empty)
            const displayName = booking.display_name || 'Booked';
            
            slotElement.innerHTML = `
                <div style="font-size: 0.85rem; font-weight: bold; color: #1f2937;">
                    ${slotTime}
                </div>
                <div style="color: #dc2626; margin-top: 2px; font-weight: bold;">
                    ${displayName}
                </div>
            `;
        } else {
            // Normal mode: show time and "Booked" text
            slotElement.innerHTML = `
                <div style="font-size: 0.9rem; font-weight: 600; color: #1f2937;">
                    ${slotTime}
                </div>
                <div style="color: #dc2626; margin-top: 2px; font-weight: bold;">
                    Booked
                </div>
            `;
        }
        
        // Re-add the indicator if it existed (will be updated by checkAndUpdatePastSlot if needed)
        if (existingIndicator) {
            slotElement.appendChild(existingIndicator);
        }
        
        // Add smart touch handler for cancellation check
        addSmartTouchHandler(slotElement, function() {
            handleBookedSlotClick(this, booking);
        }, {
            maxMovement: 15,
            preventScroll: true
        });
        slotElement.style.cursor = 'pointer';
        
        console.log(`✅ Slot ${slotTime} marked as booked for ${booking.display_name}`);
        
        // Update timeline visualization to show the gradient for current slot if applicable
        updateTimeVisualization();
    }
}

// Update slot as available (called from WebSocket)
function updateSlotAsAvailable(bookingId) {
    // Find the specific slot that matches the booking ID
    const bookedSlots = document.querySelectorAll('.time-slot.booked');
    let updatedSlot = null;
    let updatedSlotTime = null;
    let updatedSlotDate = null;
    
    bookedSlots.forEach(slot => {
        // Check if this slot matches the deleted booking ID
        if (slot.dataset.bookingId === bookingId) {
            updatedSlot = slot;
            updatedSlotTime = slot.dataset.time;
            
            // Get the date for this slot (from selected date or stored date)
            const selectedDate = getSelectedDate();
            updatedSlotDate = convertDateToISOFormat(selectedDate);
            
            // Remove booked classes
            slot.classList.remove('booked', 'my-device');
            slot.classList.add('available');
            
            // Preserve the red dot indicator if it exists (it will be updated by checkAndUpdatePastSlot)
            const existingIndicator = slot.querySelector('.completed-indicator');
            
            // Restore original slot content
            const timeText = slot.dataset.time;
            slot.innerHTML = `
                <div style="font-size: 0.9rem; font-weight: 600; color: #1f2937;">
                    ${timeText}
                </div>
            `;
            
            // Re-add the indicator if it existed (temporary, will be updated by checkAndUpdatePastSlot)
            if (existingIndicator) {
                slot.appendChild(existingIndicator);
            }
            
            // Remove booking data attributes
            delete slot.dataset.bookingId;
            delete slot.dataset.bookingDeviceId;
            delete slot.dataset.kioskBook;
            
            // Reset pastSlotChecked flag so the slot will be re-checked from CSV
            // This ensures the red dot is correctly shown/hidden based on CSV status
            delete slot.dataset.pastSlotChecked;
            
            // Restore smart touch handler
            addSmartTouchHandler(slot, function() {
                handleSlotClick(this);
            }, {
                maxMovement: 15,
                preventScroll: true
            });
            slot.style.cursor = 'pointer';
            
            console.log(`✅ Slot restored to available for booking: ${bookingId}`);
        }
    });
    
    // Reload all bookings for the current date to ensure consistency
    loadExistingBookings();
    
    // Update timeline visualization to show the gradient for current slot if applicable
    updateTimeVisualization();
    
    // Re-check the specific slot from CSV after a short delay to ensure CSV is updated
    // This will correctly show/hide the red dot based on the slot's actual status in CSV
    if (updatedSlot && updatedSlotTime && updatedSlotDate) {
        setTimeout(async () => {
            // Re-check the slot from CSV (will update red dot indicator correctly)
            await checkAndUpdatePastSlot(updatedSlot, updatedSlotDate);
            console.log('✅ Re-checked slot from CSV after booking deletion:', updatedSlotTime);
        }, 300); // Wait 300ms for backend to update CSV
    }
}

// Handle click on booked slot - check if cancellation is allowed
async function handleBookedSlotClick(slotElement, booking) {
    const bookingDeviceId = slotElement.dataset.bookingDeviceId;
    const kioskBook = slotElement.dataset.kioskBook || 'False';
    
    // Check if slot is in the past
    try {
        const response = await fetch('/api/current_time');
        const data = await response.json();
        
        if (data.success) {
            const selectedDate = getSelectedDate();
            const selectedDateISO = convertDateToISOFormat(selectedDate);
            const currentServerDate = data.time.date_string;
            const currentServerTime = data.time.total_minutes;
            
            // Parse slot time
            const [hours, minutes] = booking.slot_time.split(':').map(Number);
            const slotTime = hours * 60 + minutes;
            const slotEndTime = slotTime + 15;
            
            // If slot is in the past and on today's date, check admin mode
            if (selectedDateISO === currentServerDate && currentServerTime >= slotEndTime) {
                if (!adminMode) {
                    console.log('❌ Cannot cancel past slot as non-admin user');
                    return;
                }
            }
        }
    } catch (error) {
        console.error('❌ Error checking server time for past slot:', error);
    }
    
    // Check cancellation eligibility
    let canCancel = false;
    
    // Condition 1: Same device ID AND kiosk_book is False
    if (bookingDeviceId === currentDeviceId && kioskBook === 'False') {
        canCancel = true;
        console.log('✅ Can cancel: Same device and not kiosk booking');
    }
    
    // Condition 2: Admin mode is on (can cancel any booking)
    if (adminMode) {
        canCancel = true;
        console.log('✅ Can cancel: Admin mode enabled');
    }
    
    if (!canCancel) {
        console.log('❌ Cannot cancel: Conditions not met');
        return;
    }
    
    // Show cancellation modal
    showCancellationModal(booking);
}

function updateDebugInfo() {
    // Use the global device type
    const viewportWidth = window.innerWidth;
    const screenWidth = screen.width;
    
    // Debug logging for mobile devices
    
    // Screen Information
    const screenHeight = screen.height;
    const screenSize = `${screenWidth} x ${screenHeight}`;
    
    // Viewport Information
    const viewportHeight = window.innerHeight;
    const viewportSize = `${viewportWidth} x ${viewportHeight}`;
    
    // Orientation (based on viewport, not screen)
    const orientation = viewportHeight > viewportWidth ? 'Portrait' : 'Landscape';
    
    // Update Debug Display
    document.getElementById('deviceType').textContent = globalDeviceType;
    document.getElementById('screenSize').textContent = screenSize;
    document.getElementById('viewportSize').textContent = viewportSize;
    document.getElementById('orientation').textContent = orientation;
    
    // Add booking grid height info if debug elements exist
    const bookingGridHeightElement = document.getElementById('bookingGridHeight');
    if (bookingGridHeightElement) {
        bookingGridHeightElement.textContent = `${bookingGridHeight}px`;
    }
    
    // Add timeslot height info if debug elements exist
    const timeslotHeightElement = document.getElementById('timeslotHeight');
    if (timeslotHeightElement && window.currentSlotHeight) {
        timeslotHeightElement.textContent = `${window.currentSlotHeight}px`;
    }
    
    // Add timeslot width info if debug elements exist
    const timeslotWidthElement = document.getElementById('timeslotWidth');
    if (timeslotWidthElement && window.currentSlotWidth) {
        timeslotWidthElement.textContent = `${window.currentSlotWidth}px`;
    }
}

// Update debug info on window resize
window.addEventListener('resize', function() {
    const debugScreen = document.getElementById('debugScreen');
    if (debugScreen.classList.contains('show')) {
        updateDebugInfo();
    }
    
    // Recalculate legend height on resize (in case it wraps)
    measureLegendHeight();
    
    // Recalculate date selector height on resize
    measureDateSelectorHeight();
    
    // Note: Lunch break and section headers are content within booking grid, not fixed elements
    
    // Recalculate available height on resize
    calculateAvailableHeight();
    
    // Recalculate booking grid height on resize
    calculateBookingGridHeight();
    
    // Measure content heights within booking grid
    measureBookingGridContentHeights();
    
    // Regenerate time slots
    generateTimeSlots();
});

// Update debug info on orientation change
window.addEventListener('orientationchange', function() {
    setTimeout(function() {
        const debugScreen = document.getElementById('debugScreen');
        if (debugScreen.classList.contains('show')) {
            updateDebugInfo();
        }
        
        // Recalculate heights on orientation change
        measureLegendHeight();
        measureDateSelectorHeight();
        // Note: Lunch break and section headers are content within booking grid, not fixed elements
        calculateAvailableHeight();
        calculateBookingGridHeight();
        
        // Measure content heights within booking grid
        measureBookingGridContentHeights();
        
        // Regenerate time slots
        generateTimeSlots();
    }, 100);
});

// Date Selector Functions
async function initializeDateSelector() {
    console.log('📅 Initializing date selector...');
    
    // Update date tabs with calculated dates
    await updateDateTabs();
    
    // Add smart touch handlers to date tabs
    const dateTabs = document.querySelectorAll('.date-tab');
    dateTabs.forEach(tab => {
        addSmartTouchHandler(tab, function() {
            selectDate(this.dataset.date);
        }, {
            maxMovement: 15,
            preventScroll: true
        });
    });
    
    // Measure date selector height
    measureDateSelectorHeight();
}

// Cache for public holidays
let publicHolidaysCache = null;
let publicHolidaysCacheYear = null;

// Detect timezone and map to country code
function getCountryCodeFromTimezone() {
    try {
        // Try to get timezone from Intl.DateTimeFormat
        const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        console.log(`📍 Detected timezone: ${timezone}`);
        
        // Map common timezones to country codes
        const timezoneToCountry = {
            'Asia/Hong_Kong': 'HK',
            'Asia/Shanghai': 'CN',
            'Asia/Beijing': 'CN',
            'Asia/Tokyo': 'JP',
            'Asia/Singapore': 'SG',
            'Asia/Seoul': 'KR',
            'America/New_York': 'US',
            'America/Los_Angeles': 'US',
            'Europe/London': 'GB',
            'Australia/Sydney': 'AU',
            'America/Toronto': 'CA',
            // Add more mappings as needed
        };
        
        const countryCode = timezoneToCountry[timezone] || 'HK'; // Default to HK
        console.log(`🌍 Using country code: ${countryCode}`);
        return countryCode;
    } catch (error) {
        console.warn('⚠️ Could not detect timezone, defaulting to HK');
        return 'HK';
    }
}

async function calculateWorkingDays() {
    const today = new Date();
    const workingDays = [];
    
    // Get current timezone automatically
    try {
        const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        const now = new Date(new Date().toLocaleString('en-US', { timeZone: timezone }));
        
        // Find current working day (skip weekends)
        let currentWorkingDay = new Date(now);
        while (currentWorkingDay.getDay() === 0 || currentWorkingDay.getDay() === 6) {
            currentWorkingDay.setDate(currentWorkingDay.getDate() + 1);
        }
        
        // Check if current day is a public holiday
        let isPublicHoliday = await isHoliday(currentWorkingDay);
        while (isPublicHoliday) {
            currentWorkingDay.setDate(currentWorkingDay.getDate() + 1);
            while (currentWorkingDay.getDay() === 0 || currentWorkingDay.getDay() === 6) {
                currentWorkingDay.setDate(currentWorkingDay.getDate() + 1);
            }
            isPublicHoliday = await isHoliday(currentWorkingDay);
        }
        
        // Calculate next 3 working days
        let workingDay = new Date(currentWorkingDay);
        for (let i = 0; i < 3; i++) {
            workingDays.push(new Date(workingDay));
            workingDay.setDate(workingDay.getDate() + 1);
            
            // Skip weekends
            while (workingDay.getDay() === 0 || workingDay.getDay() === 6) {
                workingDay.setDate(workingDay.getDate() + 1);
            }
            
            // Skip public holidays
            while (await isHoliday(workingDay)) {
                workingDay.setDate(workingDay.getDate() + 1);
                while (workingDay.getDay() === 0 || workingDay.getDay() === 6) {
                    workingDay.setDate(workingDay.getDate() + 1);
                }
            }
        }
    } catch (error) {
        console.error('❌ Error in calculateWorkingDays:', error);
        // Fallback to simple weekend skipping
        let currentWorkingDay = new Date(today);
        while (currentWorkingDay.getDay() === 0 || currentWorkingDay.getDay() === 6) {
            currentWorkingDay.setDate(currentWorkingDay.getDate() + 1);
        }
        let workingDay = new Date(currentWorkingDay);
        for (let i = 0; i < 3; i++) {
            workingDays.push(new Date(workingDay));
            workingDay.setDate(workingDay.getDate() + 1);
            while (workingDay.getDay() === 0 || workingDay.getDay() === 6) {
                workingDay.setDate(workingDay.getDate() + 1);
            }
        }
    }
    
    return workingDays;
}

async function isHoliday(date) {
    // Load public holidays if not cached or year changed
    const year = date.getFullYear();
    if (!publicHolidaysCache || publicHolidaysCacheYear !== year) {
        try {
            const holidays = await loadPublicHolidays(year);
            publicHolidaysCache = holidays;
            publicHolidaysCacheYear = year;
        } catch (error) {
            console.error('Error loading public holidays:', error);
            return false; // If API fails, don't treat as holiday
        }
    }
    
    // Check if the date is a public holiday
    const dateStr = date.toISOString().split('T')[0];
    return publicHolidaysCache.some(holiday => holiday.date === dateStr);
}

async function loadPublicHolidays(year) {
    try {
        // Using Nager.Date API (free, no API key required)
        // Get country code from timezone
        const countryCode = getCountryCodeFromTimezone();
        const response = await fetch(`https://date.nager.at/api/v3/PublicHolidays/${year}/${countryCode}`);
        if (response.ok) {
            const holidays = await response.json();
            console.log(`✅ Loaded ${holidays.length} public holidays for ${countryCode} in ${year}`);
            return holidays;
        } else {
            console.warn(`⚠️ Failed to load public holidays, status: ${response.status}`);
            return [];
        }
    } catch (error) {
        console.error('❌ Error fetching public holidays:', error);
        return [];
    }
}

function formatDate(date) {
    const day = date.getDate();
    const month = date.toLocaleDateString('en-US', { month: 'short' });
    const weekday = date.toLocaleDateString('en-US', { weekday: 'short' });
    return `${day} ${month} (${weekday})`;
}

function convertDateToISOFormat(dateString) {
    // Convert "25 Oct (Fri)" to "2025-10-25"
    if (dateString === 'Today') {
        const today = new Date();
        return today.toISOString().split('T')[0];
    }
    
    // Parse the date string
    const parts = dateString.split(' ');
    if (parts.length >= 2) {
        const day = parseInt(parts[0]);
        const month = parts[1];
        
        // Map month names to numbers
        const monthMap = {
            'Jan': '01', 'Feb': '02', 'Mar': '03', 'Apr': '04',
            'May': '05', 'Jun': '06', 'Jul': '07', 'Aug': '08',
            'Sep': '09', 'Oct': '10', 'Nov': '11', 'Dec': '12'
        };
        
        const monthNum = monthMap[month];
        if (monthNum) {
            const currentYear = new Date().getFullYear();
            return `${currentYear}-${monthNum}-${day.toString().padStart(2, '0')}`;
        }
    }
    
    // Fallback to current date
    return new Date().toISOString().split('T')[0];
}

async function updateDateTabs() {
    const workingDays = await calculateWorkingDays();
    const dateTabs = document.querySelectorAll('.date-tab');
    
    dateTabs.forEach((tab, index) => {
        if (workingDays[index]) {
            const formattedDate = formatDate(workingDays[index]);
            tab.textContent = formattedDate;
        }
    });
    
    console.log('📅 Date tabs updated with working days');
}

function selectDate(dateType) {
    console.log(`📅 Date selected: ${dateType}`);
    
    // Remove active class from all tabs
    const dateTabs = document.querySelectorAll('.date-tab');
    dateTabs.forEach(tab => tab.classList.remove('active'));
    
    // Add active class to selected tab
    const selectedTab = document.querySelector(`[data-date="${dateType}"]`);
    if (selectedTab) {
        selectedTab.classList.add('active');
    }
    
    // Reset pastSlotChecked flags for all slots when switching dates
    document.querySelectorAll('.time-slot').forEach(slot => {
        delete slot.dataset.pastSlotChecked;
    });
    
    // Regenerate time slots for the selected date
    generateTimeSlots();
    
    // Reload bookings for the new date
    loadExistingBookings();
    
    // Update time visualization for the selected date
    updateTimeVisualization();
}

function measureDateSelectorHeight() {
    const dateSelectorElement = document.getElementById('dateSelector');
    if (dateSelectorElement) {
        dateSelectorHeight = dateSelectorElement.offsetHeight;
        console.log(`📏 Date selector height measured: ${dateSelectorHeight}px`);
    } else {
        console.warn('⚠️ Date selector element not found');
    }
}

function getDateSelectorHeight() {
    return dateSelectorHeight;
}

// Function to measure and store lunch break height
function measureLunchBreakHeight() {
    const lunchBreakElement = document.querySelector('.lunch-break');
    if (lunchBreakElement) {
        lunchBreakHeight = lunchBreakElement.offsetHeight;
        console.log(`📏 Lunch break height measured: ${lunchBreakHeight}px`);
    } else {
        console.warn('⚠️ Lunch break element not found');
        lunchBreakHeight = 0;
    }
}

// Function to get current lunch break height
function getLunchBreakHeight() {
    return lunchBreakHeight;
}

// Function to measure and store section headers height
function measureSectionHeadersHeight() {
    const sectionHeaders = document.querySelectorAll('.section-header');
    sectionHeadersHeight = Array.from(sectionHeaders).reduce((total, header) => total + header.offsetHeight, 0);
    console.log(`📏 Section headers height measured: ${sectionHeadersHeight}px (${sectionHeaders.length} headers)`);
}

// Function to get current section headers height
function getSectionHeadersHeight() {
    return sectionHeadersHeight;
}

// Function to measure content heights within booking grid
function measureBookingGridContentHeights() {
    // Measure Morning Slots Header
    const morningHeader = document.querySelector('.morning-section .section-header');
    if (morningHeader) {
        morningSlotsHeaderHeight = morningHeader.offsetHeight;
        console.log(`📏 Morning Slots Header height: ${morningSlotsHeaderHeight}px`);
    } else {
        console.warn('⚠️ Morning slots header not found');
        morningSlotsHeaderHeight = 0;
    }
    
    // Measure Lunch Break Content
    const lunchBreak = document.querySelector('.lunch-break');
    if (lunchBreak) {
        lunchBreakContentHeight = lunchBreak.offsetHeight;
        console.log(`📏 Lunch Break height: ${lunchBreakContentHeight}px`);
    } else {
        console.warn('⚠️ Lunch break not found');
        lunchBreakContentHeight = 0;
    }
    
    // Measure Afternoon Slots Header
    const afternoonHeader = document.querySelector('.afternoon-section .section-header');
    if (afternoonHeader) {
        afternoonSlotsHeaderHeight = afternoonHeader.offsetHeight;
        console.log(`📏 Afternoon Slots Header height: ${afternoonSlotsHeaderHeight}px`);
    } else {
        console.warn('⚠️ Afternoon slots header not found');
        afternoonSlotsHeaderHeight = 0;
    }
    
    // Calculate total content height and usable space
    const totalContentHeight = morningSlotsHeaderHeight + lunchBreakContentHeight + afternoonSlotsHeaderHeight;
    const usableSpaceForTimeSlots = bookingGridHeight - totalContentHeight;
    
    console.log(`📏 BOOKING GRID CONTENT BREAKDOWN:`);
    console.log(`   Booking Grid Height: ${bookingGridHeight}px`);
    console.log(`   Morning Slots Header: ${morningSlotsHeaderHeight}px`);
    console.log(`   Lunch Break: ${lunchBreakContentHeight}px`);
    console.log(`   Afternoon Slots Header: ${afternoonSlotsHeaderHeight}px`);
    console.log(`   Total Content Height: ${totalContentHeight}px`);
    console.log(`   Usable Space for Time Slots: ${usableSpaceForTimeSlots}px`);
    
    return {
        morningHeader: morningSlotsHeaderHeight,
        lunchBreak: lunchBreakContentHeight,
        afternoonHeader: afternoonSlotsHeaderHeight,
        totalContent: totalContentHeight,
        usableSpace: usableSpaceForTimeSlots
    };
}

// Function to generate time slots
function generateTimeSlots() {
    const contentHeights = measureBookingGridContentHeights();
    const usableSpace = contentHeights.usableSpace;
    
    // Calculate orientation directly to ensure fresh value
    const isPortrait = window.innerHeight > window.innerWidth;
    const morningRows = isPortrait ? 4 : 2; // 4 rows in portrait to fit all 10 morning slots (09:30-11:45)
    const afternoonRows = isPortrait ? 4 : 3;
    const totalRows = morningRows + afternoonRows;
    
    // Calculate slot height accounting for gaps
    const gapSize = 8; // 8px gap between slots
    const columns = isPortrait ? 3 : 5;
    
    // Calculate height per row (which becomes height per slot)
    const usableSpaceBuffer = 38;
    const rowGaps = (totalRows - 1) * gapSize;
    const slotHeight = (globalDeviceType === 'Phone' && isPortrait)
        ? Math.floor((usableSpace - usableSpaceBuffer - rowGaps) / totalRows)
        : Math.max(50, Math.floor((usableSpace - usableSpaceBuffer - rowGaps) / totalRows));
    
    // Calculate slot width (container width minus padding, divided by columns)
    const containerWidth = document.querySelector('.booking-grid').offsetWidth;
    const containerPadding = 0; // No left/right padding on booking-grid
    const columnGaps = (columns - 1) * gapSize;
    const slotWidth = Math.floor((containerWidth - containerPadding - columnGaps) / columns);
    
    // Store globally for debug info
    window.currentSlotHeight = slotHeight;
    window.currentSlotWidth = slotWidth;
    
    // Calculate total slots for logging purposes
    const totalSlots = (morningRows * columns) + (afternoonRows * columns);
    
    console.log(`🎯 TIME SLOTS GENERATION:`);
    console.log(`   Orientation: ${isPortrait ? 'Portrait' : 'Landscape'}`);
    console.log(`   Morning Rows: ${morningRows} × ${columns} = ${morningRows * columns} slots`);
    console.log(`   Afternoon Rows: ${afternoonRows} × ${columns} = ${afternoonRows * columns} slots`);
    console.log(`   Total Rows: ${totalRows}`);
    console.log(`   Total Slots: ${totalSlots}`);
    console.log(`   Usable Space: ${usableSpace}px`);
    console.log(`   Usable Space Buffer: ${usableSpaceBuffer}px`);
    console.log(`   Row Gaps: ${rowGaps}px`);
    console.log(`   Slot Height: ${slotHeight}px`);
    console.log(`   Slot Width: ${slotWidth}px`);
    
    // Generate morning time slots
    generateMorningTimeSlots(morningRows, slotHeight, isPortrait);
    
    // Generate afternoon time slots
    generateAfternoonTimeSlots(afternoonRows, slotHeight, isPortrait);
}

// Function to generate morning time slots
function generateMorningTimeSlots(rows, slotHeight, isPortrait) {
    const morningGrid = document.getElementById('morningTimeSlots');
    if (!morningGrid) return;
    
    morningGrid.innerHTML = '';
    
    // Morning time slots (09:30 - 12:00) - 15 minute intervals
    const morningTimes = [
        '09:30', '09:45',
        '10:00', '10:15', '10:30', '10:45',
        '11:00', '11:15', '11:30', '11:45'
    ];
    
    // Generate morning time slots - limit by rows × columns
    const columns = isPortrait ? 3 : 5;
    const maxSlots = rows * columns;
    
    for (let i = 0; i < Math.min(morningTimes.length, maxSlots); i++) {
        const timeSlot = document.createElement('div');
        timeSlot.className = 'time-slot available';
        timeSlot.style.height = slotHeight + 'px';
        timeSlot.dataset.time = morningTimes[i];
        
        // Set slot content
        timeSlot.innerHTML = `
            <div style="font-size: 0.9rem; font-weight: 600; color: #1f2937;">
                ${morningTimes[i]}
            </div>
        `;
        
        // Add smart touch handler
        addSmartTouchHandler(timeSlot, function() {
            handleSlotClick(this);
        }, {
            maxMovement: 15,
            preventScroll: true
        });
        
        morningGrid.appendChild(timeSlot);
    }
    
    console.log(`🌅 Generated ${Math.min(morningTimes.length, maxSlots)} morning slots (${rows} rows × ${columns} columns)`);
}

// Function to generate afternoon time slots
function generateAfternoonTimeSlots(rows, slotHeight, isPortrait) {
    const afternoonGrid = document.getElementById('afternoonTimeSlots');
    if (!afternoonGrid) return;
    
    afternoonGrid.innerHTML = '';
    
    // Afternoon time slots (14:00 - 16:45) - 15 minute intervals
    const afternoonTimes = [
        '14:00', '14:15', '14:30', '14:45',
        '15:00', '15:15', '15:30', '15:45',
        '16:00', '16:15', '16:30', '16:45'
    ];
    
    // Generate afternoon time slots - limit by rows × columns
    const columns = isPortrait ? 3 : 5;
    const maxSlots = rows * columns;
    
    for (let i = 0; i < Math.min(afternoonTimes.length, maxSlots); i++) {
        const timeSlot = document.createElement('div');
        timeSlot.className = 'time-slot available';
        timeSlot.style.height = slotHeight + 'px';
        timeSlot.dataset.time = afternoonTimes[i];
        
        // Set slot content
        timeSlot.innerHTML = `
            <div style="font-size: 0.9rem; font-weight: 600; color: #1f2937;">
                ${afternoonTimes[i]}
            </div>
        `;
        
        // Add smart touch handler
        addSmartTouchHandler(timeSlot, function() {
            handleSlotClick(this);
        }, {
            maxMovement: 15,
            preventScroll: true
        });
        
        afternoonGrid.appendChild(timeSlot);
    }
    
    console.log(`🌙 Generated ${Math.min(afternoonTimes.length, maxSlots)} afternoon slots (${rows} rows × ${columns} columns)`);
}

function calculateAvailableHeight() {
    const viewportHeight = window.innerHeight;
    const container = document.querySelector('.container');
    const header = document.querySelector('.header');
    const footer = document.querySelector('.footer-section');
    
    const headerHeight = header?.offsetHeight || 0;
    const footerHeight = footer?.offsetHeight || 0;
    const containerHeight = container?.offsetHeight || viewportHeight;
    
    // Calculate available height for content
    const BUFFER_HEIGHT = 5; // Small buffer for any unaccounted spacing
    const fixedElementsHeight = headerHeight + legendHeight + dateSelectorHeight + footerHeight;
    availableHeight = containerHeight - fixedElementsHeight - BUFFER_HEIGHT;
    
    console.log(`📏 HEIGHT CALCULATION BREAKDOWN:`);
    console.log(`   Container Height: ${containerHeight}px`);
    console.log(`   Header Height: ${headerHeight}px`);
    console.log(`   Legend Height: ${legendHeight}px`);
    console.log(`   Date Selector Height: ${dateSelectorHeight}px`);
    console.log(`   Footer Height: ${footerHeight}px`);
    console.log(`   Fixed Elements Total: ${fixedElementsHeight}px`);
    console.log(`   Buffer Height: ${BUFFER_HEIGHT}px`);
    console.log(`   Available Height: ${availableHeight}px`);
    
    return availableHeight;
}

function getAvailableHeight() {
    return availableHeight;
}

function calculateBookingGridHeight() {
    const viewportHeight = window.innerHeight;
    const container = document.querySelector('.container');
    const header = document.querySelector('.header');
    const footer = document.querySelector('.footer-section');
    
    const headerHeight = header?.offsetHeight || 0;
    const footerHeight = footer?.offsetHeight || 0;
    const containerHeight = container?.offsetHeight || viewportHeight;
    
    // Calculate available height for booking grid
    const BUFFER_HEIGHT = 5; // Small buffer for any unaccounted spacing
    const fixedElementsHeight = headerHeight + legendHeight + dateSelectorHeight + footerHeight;
    bookingGridHeight = containerHeight - fixedElementsHeight - BUFFER_HEIGHT;
    
    // Apply height to booking grid
    const bookingGrid = document.getElementById('bookingGrid');
    if (bookingGrid) {
        bookingGrid.style.height = bookingGridHeight + 'px';
        bookingGrid.style.maxHeight = bookingGridHeight + 'px';
        bookingGrid.style.flex = 'none'; // Override flex: 1
        
        
        console.log(`📏 BOOKING GRID HEIGHT CALCULATION:`);
        console.log(`   Container Height: ${containerHeight}px`);
        console.log(`   Header Height: ${headerHeight}px`);
        console.log(`   Legend Height: ${legendHeight}px`);
        console.log(`   Date Selector Height: ${dateSelectorHeight}px`);
        console.log(`   Footer Height: ${footerHeight}px`);
        console.log(`   Fixed Elements Total: ${fixedElementsHeight}px`);
        console.log(`   Buffer Height: ${BUFFER_HEIGHT}px`);
        console.log(`   Booking Grid Height: ${bookingGridHeight}px`);
    } else {
        console.warn('⚠️ Booking grid element not found');
    }
    
    return bookingGridHeight;
}

function getBookingGridHeight() {
    return bookingGridHeight;
}

// ========================================
// BOOKING FUNCTIONALITY
// ========================================

// Global variables for booking
let currentSelectedSlot = null;
let currentSelectedDate = null;
let currentBookingReferenceId = null;
let swipeVerified = false;

// Initialize booking functionality
function initializeBooking() {
    console.log('🎯 Initializing booking functionality...');
    
    // Add click handlers to all time slots
    addSlotClickHandlers();
    
    // Initialize swipe verification
    initializeSwipeVerification();
}

// ========================================
// SMART TOUCH HANDLING (for iPad/touch devices)
// ========================================

// Smart touch handler - distinguishes taps from scrolls
// Tracks touch movement and only triggers click if movement is minimal
function addSmartTouchHandler(element, clickHandler, options = {}) {
    const {
        maxMovement = 15, // Maximum pixels of movement to still count as a click
        preventScroll = true // Prevent default scroll behavior
    } = options;
    
    let touchStartX = null;
    let touchStartY = null;
    let touchStartTime = null;
    let isScrolling = false;
    let touchHandled = false; // Track if touch event already handled the click
    
    // Touch start - record initial position
    element.addEventListener('touchstart', function(e) {
        const touch = e.touches[0];
        touchStartX = touch.clientX;
        touchStartY = touch.clientY;
        touchStartTime = Date.now();
        isScrolling = false;
        touchHandled = false; // Reset flag
        
        if (preventScroll) {
            // Prevent default scroll on this element
            element.style.touchAction = 'manipulation';
        }
    }, { passive: false });
    
    // Touch move - check if user is scrolling
    element.addEventListener('touchmove', function(e) {
        if (touchStartX === null || touchStartY === null) return;
        
        const touch = e.touches[0];
        const deltaX = Math.abs(touch.clientX - touchStartX);
        const deltaY = Math.abs(touch.clientY - touchStartY);
        const totalMovement = Math.sqrt(deltaX * deltaX + deltaY * deltaY);
        
        // If movement exceeds threshold, it's a scroll, not a click
        if (totalMovement > maxMovement) {
            isScrolling = true;
        }
    }, { passive: true });
    
    // Touch end - trigger click if it was a tap (not a scroll)
    element.addEventListener('touchend', function(e) {
        if (touchStartX === null || touchStartY === null) return;
        
        const touch = e.changedTouches[0];
        const deltaX = Math.abs(touch.clientX - touchStartX);
        const deltaY = Math.abs(touch.clientY - touchStartY);
        const totalMovement = Math.sqrt(deltaX * deltaX + deltaY * deltaY);
        const touchDuration = Date.now() - touchStartTime;
        
        // Only trigger click if:
        // 1. Movement was minimal (within threshold)
        // 2. User wasn't scrolling
        // 3. Touch duration was reasonable (< 500ms to avoid long press)
        if (!isScrolling && totalMovement <= maxMovement && touchDuration < 500) {
            // Prevent default to avoid double-firing with click event
            e.preventDefault();
            e.stopPropagation();
            
            // Mark as handled to prevent click event from firing
            touchHandled = true;
            
            // Trigger the click handler
            if (clickHandler) {
                clickHandler.call(element, e);
            }
        }
        
        // Reset tracking
        touchStartX = null;
        touchStartY = null;
        touchStartTime = null;
        isScrolling = false;
        
        // Reset touchHandled flag after a short delay to allow click event to check it
        setTimeout(() => {
            touchHandled = false;
        }, 300);
    }, { passive: false });
    
    // Also keep regular click handler for mouse/desktop users
    // On touch devices, this will fire ~300ms after touchend, but we prevent it if touch already handled
    element.addEventListener('click', function(e) {
        // Only handle click if it wasn't already handled by touch event
        if (!touchHandled && clickHandler) {
            clickHandler.call(element, e);
        }
    });
}

// Add click handlers to time slots (with smart touch support)
function addSlotClickHandlers() {
    const timeSlots = document.querySelectorAll('.time-slot');
    timeSlots.forEach(slot => {
        // Use smart touch handler for better iPad/touch device support
        addSmartTouchHandler(slot, function() {
            handleSlotClick(this);
        }, {
            maxMovement: 15, // Allow up to 15px movement
            preventScroll: true
        });
    });
    console.log(`✅ Added smart touch handlers to ${timeSlots.length} time slots`);
}

// Handle slot click
async function handleSlotClick(slotElement) {
    // Check if user has access token
    if (!hasAccessToken()) {
        // Show access required modal (simple message, no QR code)
        showAccessRequiredModal();
        return;
    }
    
    // Check if slot is already booked
    if (slotElement.classList.contains('booked')) {
        console.log(`❌ Slot is already booked, cannot open booking modal`);
        return;
    }
    
    // Check if slot is in the past
    try {
        const response = await fetch('/api/current_time');
        const data = await response.json();
        
        if (data.success) {
            const currentServerTime = data.time.total_minutes;
            const currentServerDate = data.time.date_string;
            const selectedDate = getSelectedDate();
            const selectedDateISO = convertDateToISOFormat(selectedDate);
            
            // Only check for past slots if it's today
            if (selectedDateISO === currentServerDate) {
                const slotTimeStr = slotElement.dataset.time;
                if (slotTimeStr) {
                    const [hours, minutes] = slotTimeStr.split(':').map(Number);
                    const slotTime = hours * 60 + minutes;
                    
                    // If slot is in the past, only allow booking if admin mode is on
                    if (currentServerTime >= slotTime + 15) {
                        if (!adminMode) {
                            console.log(`❌ Cannot book past slot (${slotTimeStr}) as non-admin user`);
                            return;
                        }
                    }
                }
            }
        }
    } catch (error) {
        console.error('❌ Error checking if slot is past:', error);
        // Continue with booking if there's an error checking time
    }
    
    // Get slot time and date
    const slotTime = slotElement.textContent.trim();
    const selectedDate = getSelectedDate();
    
    console.log(`🎯 Slot clicked: ${slotTime} on ${selectedDate}`);
    
    // Store current selection
    currentSelectedSlot = slotTime;
    currentSelectedDate = selectedDate;
    
    // Show booking modal
    showBookingModal();
}

// Get currently selected date
function getSelectedDate() {
    const activeTab = document.querySelector('.date-tab.active');
    if (activeTab) {
        return activeTab.textContent.trim();
    }
    return 'Today'; // Default fallback
}

// Show booking modal
function showBookingModal() {
    const modal = document.getElementById('bookingModal');
    if (modal) {
        modal.style.display = 'flex';
        console.log('📋 Booking modal opened');
        
        // Generate booking reference ID when modal opens
        currentBookingReferenceId = generateBookingReferenceId();
        console.log('🎫 Generated booking ID:', currentBookingReferenceId);
        
        // Reset swipe verification
        resetSwipeVerification();
    }
}

// Close booking modal
function closeModal() {
    const modal = document.getElementById('bookingModal');
    if (modal) {
        modal.style.display = 'none';
        console.log('📋 Booking modal closed');
        
        // Clear selection
        currentSelectedSlot = null;
        currentSelectedDate = null;
        
        // Reset swipe verification
        resetSwipeVerification();
    }
}

// Generate booking reference ID
function generateBookingReferenceId() {
    // Valid characters: A-Z except I and O
    const validChars = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    // Valid digits: 0-9 except 0 and 1
    const validDigits = '23456789';
    
    // Generate random character
    const randomChar = validChars.charAt(Math.floor(Math.random() * validChars.length));
    
    // Generate two random digits
    const digit1 = validDigits.charAt(Math.floor(Math.random() * validDigits.length));
    const digit2 = validDigits.charAt(Math.floor(Math.random() * validDigits.length));
    
    return randomChar + digit1 + digit2;
}

// Show confirmation modal
function showConfirmationModal() {
    const modal = document.getElementById('confirmationModal');
    const referenceIdElement = document.getElementById('bookingReferenceId');
    
    if (modal && referenceIdElement) {
        // Use the already generated booking ID
        referenceIdElement.textContent = currentBookingReferenceId;
        
        // Show modal
        modal.style.display = 'flex';
        console.log('✅ Confirmation modal opened with reference ID:', currentBookingReferenceId);
    }
}

// Close confirmation modal
function closeConfirmationModal() {
    const modal = document.getElementById('confirmationModal');
    if (modal) {
        modal.style.display = 'none';
        console.log('📋 Confirmation modal closed');
    }
}

// Show cancellation modal
function showCancellationModal(booking) {
    const modal = document.getElementById('cancellationModal');
    const referenceIdElement = document.getElementById('cancelBookingReferenceId');
    const completeBtn = document.getElementById('completeBtn');
    
    if (modal && referenceIdElement) {
        // Set the booking reference ID
        referenceIdElement.textContent = booking.booking_id;
        
        // Store the booking ID and slot info for cancellation
        window.currentCancelBookingId = booking.booking_id;
        window.currentCancelBookingDate = booking.slot_date;
        window.currentCancelBookingTime = booking.slot_time;
        
        // Show/hide "Completed - Free Slot" button based on admin mode
        if (completeBtn) {
            if (adminMode) {
                completeBtn.style.display = 'block';
            } else {
                completeBtn.style.display = 'none';
            }
        }
        
        // Show modal
        modal.style.display = 'flex';
        console.log('❌ Cancellation modal opened for booking:', booking.booking_id);
    }
}

// Close cancellation modal
function closeCancellationModal() {
    const modal = document.getElementById('cancellationModal');
    if (modal) {
        modal.style.display = 'none';
        console.log('📋 Cancellation modal closed');
        
        // Clear cancellation data
        window.currentCancelBookingId = null;
        window.currentCancelBookingDate = null;
        window.currentCancelBookingTime = null;
    }
}

// Confirm booking (placeholder for now)
async function confirmBooking() {
    // Validate swipe verification
    if (!swipeVerified) {
        alert('Please complete the verification by swiping the slider');
        return;
    }
    
    // Validate slot selection only
    if (!currentSelectedSlot || !currentSelectedDate) {
        alert('No slot selected');
        return;
    }
    
    // Convert date format from "25 Oct (Fri)" to "2025-10-25"
    const formattedDate = convertDateToISOFormat(currentSelectedDate);
    
    // Prepare booking data (no username for privacy)
    const bookingData = {
        booking_id: currentBookingReferenceId,
        display_name: '',  // Empty for privacy
        slot_date: formattedDate,
        slot_time: currentSelectedSlot,
        device_id: getOrCreateDeviceId(),
        kiosk_book: kioskMode ? 'True' : 'False'  // Set based on kiosk mode state
    };
    
    try {
        // Call backend API to create booking
        const headers = {
            'Content-Type': 'application/json',
        };
        
        // Add access token if available
        if (accessToken) {
            headers['X-Access-Token'] = accessToken;
        }
        
        const response = await fetch('/api/bookings', {
            method: 'POST',
            headers: headers,
            body: JSON.stringify(bookingData)
        });
        
        const result = await response.json();
        
        if (result.success) {
            console.log('✅ Booking created successfully:', result.booking);
            
            // Close booking modal
            closeModal();
            
            // Show confirmation modal
            showConfirmationModal();
        } else {
            console.error('❌ Booking failed:', result.message);
            alert('Booking failed: ' + result.message);
        }
    } catch (error) {
        console.error('❌ Error creating booking:', error);
        alert('Error creating booking. Please try again.');
    }
}

// Confirm cancellation
async function confirmCancellation() {
    const bookingId = window.currentCancelBookingId;
    
    if (!bookingId) {
        console.error('❌ No booking ID to cancel');
        return;
    }
    
    try {
        // Call backend API to delete booking
        const headers = {
            'Content-Type': 'application/json',
        };
        
        // Add access token if available
        if (accessToken) {
            headers['X-Access-Token'] = accessToken;
        }
        
        const response = await fetch(`/api/bookings/${bookingId}`, {
            method: 'DELETE',
            headers: headers,
            body: JSON.stringify({ status: 'Cancelled' })
        });
        
        const result = await response.json();
        
        if (result.success) {
            console.log('✅ Booking cancelled successfully:', bookingId);
            
            // Close cancellation modal
            closeCancellationModal();
            
            // The WebSocket will update the UI automatically
        } else {
            console.error('❌ Cancellation failed:', result.message);
            alert('Cancellation failed: ' + result.message);
        }
    } catch (error) {
        console.error('❌ Error cancelling booking:', error);
        alert('Error cancelling booking. Please try again.');
    }
}

// Confirm completed - same as cancellation but different intent
// Show completion details modal
async function confirmCompleted() {
    // Save booking ID before closing modal (which clears it)
    const bookingId = window.currentCancelBookingId;
    const bookingDate = window.currentCancelBookingDate;
    const bookingTime = window.currentCancelBookingTime;
    
    if (!bookingId) {
        console.error('❌ No booking ID to complete');
        alert('Error: No booking ID found. Please try again.');
        return;
    }
    
    // Close cancellation modal first (this will clear the booking ID)
    closeCancellationModal();
    
    // Restore booking ID for the completion modal
    window.currentCancelBookingId = bookingId;
    window.currentCancelBookingDate = bookingDate;
    window.currentCancelBookingTime = bookingTime;
    
    // Load support categories
    await loadSupportCategories();
    
    // Show completion details modal
    const modal = document.getElementById('completionDetailsModal');
    if (modal) {
        modal.style.display = 'flex';
        
        // Clear previous inputs
        document.getElementById('completionBookedBy').value = '';
        document.getElementById('completionClosure').value = '';
        
        // Focus on the name input
        setTimeout(() => {
            document.getElementById('completionBookedBy').focus();
        }, 100);
    }
}

// Load support categories
async function loadSupportCategories() {
    try {
        const response = await fetch('/api/support-categories');
        const data = await response.json();
        
        if (data.success && data.categories) {
            const select = document.getElementById('completionClosure');
            if (select) {
                // Clear existing options except the first one
                select.innerHTML = '<option value="">Select a category...</option>';
                
                // Add categories
                data.categories.forEach(category => {
                    const option = document.createElement('option');
                    option.value = category;
                    option.textContent = category;
                    select.appendChild(option);
                });
            }
        }
    } catch (error) {
        console.error('❌ Error loading support categories:', error);
    }
}

// Submit completion with details
async function submitCompletion(event) {
    // Prevent any default form submission
    if (event) {
        event.preventDefault();
        event.stopPropagation();
    }
    
    const bookingId = window.currentCancelBookingId;
    
    if (!bookingId) {
        console.error('❌ No booking ID to complete');
        alert('Error: No booking ID found. Please try again.');
        return;
    }
    
    const remarkInput = document.getElementById('completionBookedBy');
    const closureSelect = document.getElementById('completionClosure');
    
    if (!remarkInput || !closureSelect) {
        console.error('❌ Completion form elements not found');
        alert('Error: Form elements not found. Please refresh the page.');
        return;
    }
    
    const remark = remarkInput.value.trim();
    const closure = closureSelect.value;
    
    // Closure is required
    if (!closure) {
        alert('Please select a closure category');
        closureSelect.focus();
        return;
    }
    
    try {
        console.log('🔄 Submitting completion for booking:', bookingId, 'with closure:', closure, 'and remark:', remark);
        
        // Call backend API to delete booking with "Completed" status and details
        const headers = {
            'Content-Type': 'application/json',
        };
        
        // Add access token if available
        if (accessToken) {
            headers['X-Access-Token'] = accessToken;
        }
        
        const response = await fetch(`/api/bookings/${bookingId}`, {
            method: 'DELETE',
            headers: headers,
            body: JSON.stringify({ 
                status: 'Completed',
                remark: remark,
                closure: closure
            })
        });
        
        console.log('📡 Response status:', response.status, response.statusText);
        
        if (!response.ok) {
            const errorText = await response.text();
            console.error('❌ HTTP error:', response.status, errorText);
            alert(`Error: Server returned ${response.status}. Please try again.`);
            return;
        }
        
        const result = await response.json();
        console.log('📦 Response data:', result);
        
        if (result.success) {
            console.log('✅ Booking completed successfully:', bookingId);
            
            // Store slot info before deletion (WebSocket will update the slot)
            const slotTime = window.currentCancelBookingTime;
            const slotDate = window.currentCancelBookingDate;
            
            // Close completion details modal
            closeCompletionDetailsModal();
            
            // Wait for WebSocket update to process, then re-check CSV
            // The backend has already written "Completed" to CSV, but the slot
            // might have been updated to "available" by the WebSocket handler
            setTimeout(async () => {
                if (!slotTime) {
                    console.warn('⚠️ Slot time not stored, cannot re-check');
                    return;
                }
                
                // Find slot by time (not booking-id, since booking is deleted)
                const selectedDate = getSelectedDate();
                const selectedDateISO = convertDateToISOFormat(selectedDate);
                
                // Use stored date if it matches the selected date, otherwise use selected date
                // (The slot should be visible on the currently selected date)
                const checkDate = (slotDate && slotDate === selectedDateISO) ? slotDate : selectedDateISO;
                
                const slotElement = document.querySelector(`[data-time="${slotTime}"]`);
                if (slotElement) {
                    // Force re-check by resetting the flag
                    delete slotElement.dataset.pastSlotChecked;
                    // Re-check from CSV (should now show "Booked" with Completed status)
                    await checkAndUpdatePastSlot(slotElement, checkDate);
                    console.log('✅ Re-checked slot from CSV after completion:', slotTime, 'on', checkDate);
                } else {
                    console.warn('⚠️ Slot element not found for time:', slotTime, 'on date:', checkDate);
                }
            }, 300); // Wait 300ms for WebSocket update to process
            
            // The WebSocket will update the UI automatically
        } else {
            console.error('❌ Completion failed:', result.message);
            alert('Completion failed: ' + (result.message || 'Unknown error'));
        }
    } catch (error) {
        console.error('❌ Error completing booking:', error);
        alert('Error completing booking: ' + error.message);
    }
}

// Close completion details modal
function closeCompletionDetailsModal() {
    const modal = document.getElementById('completionDetailsModal');
    if (modal) {
        modal.style.display = 'none';
        console.log('📋 Completion details modal closed');
    }
}

// Handle Enter key press in completion modal
function handleCompletionKeypress(event) {
    if (event.key === 'Enter') {
        event.preventDefault();
        submitCompletion();
    }
}

// ========================================
// SWIPE VERIFICATION
// ========================================

// Reset swipe verification
function resetSwipeVerification() {
    swipeVerified = false;
    const handle = document.getElementById('swipeHandle');
    const confirmBtn = document.getElementById('confirmBookingBtn');
    
    if (handle) {
        handle.style.left = '4px';
        handle.innerHTML = '<i class="fas fa-arrow-right"></i>';
    }
    
    if (confirmBtn) {
        confirmBtn.disabled = true;
        confirmBtn.classList.add('btn-disabled');
    }
}

// Initialize swipe verification
function initializeSwipeVerification() {
    const handle = document.getElementById('swipeHandle');
    const track = document.querySelector('.swipe-track');
    if (!handle || !track) return;
    
    let isDragging = false;
    let startX = 0;
    let initialHandleLeft = 4; // Always start at 4px
    let currentX = 0;
    let hasMoved = false; // Track if user has actually dragged
    
    // Calculate dimensions - use a function to recalculate on each drag start
    function getDimensions() {
        const trackWidth = track.offsetWidth;
        const handleWidth = handle.offsetWidth;
        const maxDistance = trackWidth - handleWidth - 8; // 8px for padding (4px on each side)
        const completionThreshold = maxDistance * 0.92; // Require 92% of the track to be swiped
        return { trackWidth, handleWidth, maxDistance, completionThreshold };
    }
    
    // Mouse events
    handle.addEventListener('mousedown', (e) => {
        isDragging = true;
        hasMoved = false;
        // Get actual current position from computed style
        const currentLeft = parseFloat(getComputedStyle(handle).left) || 4;
        initialHandleLeft = currentLeft;
        startX = e.clientX;
        handle.style.transition = 'none';
        e.preventDefault();
        e.stopPropagation();
    });
    
    document.addEventListener('mousemove', (e) => {
        if (!isDragging) return;
        
        const { maxDistance, completionThreshold } = getDimensions();
        const deltaX = e.clientX - startX;
        
        // Only allow movement if there's actual drag (at least 5px movement)
        if (Math.abs(deltaX) > 5) {
            hasMoved = true;
        }
        
        // Only update position if user has actually dragged
        if (hasMoved) {
            currentX = initialHandleLeft + deltaX;
            currentX = Math.max(4, Math.min(currentX, maxDistance));
            handle.style.left = currentX + 'px';
            
            // Check if completed - require at least 92% of the track AND actual movement
            if (currentX >= completionThreshold && hasMoved) {
                completeSwipeVerification();
            }
        }
    });
    
    document.addEventListener('mouseup', () => {
        if (isDragging) {
            isDragging = false;
            hasMoved = false;
            handle.style.transition = 'left 0.3s ease';
            
            // If not completed, snap back
            if (!swipeVerified) {
                handle.style.left = '4px';
            }
        }
    });
    
    // Touch events for mobile
    handle.addEventListener('touchstart', (e) => {
        isDragging = true;
        hasMoved = false;
        // Get actual current position from computed style
        const currentLeft = parseFloat(getComputedStyle(handle).left) || 4;
        initialHandleLeft = currentLeft;
        startX = e.touches[0].clientX;
        handle.style.transition = 'none';
        e.preventDefault();
        e.stopPropagation();
    });
    
    document.addEventListener('touchmove', (e) => {
        if (!isDragging) return;
        
        const { maxDistance, completionThreshold } = getDimensions();
        const deltaX = e.touches[0].clientX - startX;
        
        // Only allow movement if there's actual drag (at least 5px movement)
        if (Math.abs(deltaX) > 5) {
            hasMoved = true;
        }
        
        // Only update position if user has actually dragged
        if (hasMoved) {
            currentX = initialHandleLeft + deltaX;
            currentX = Math.max(4, Math.min(currentX, maxDistance));
            handle.style.left = currentX + 'px';
            
            // Check if completed - require at least 92% of the track AND actual movement
            if (currentX >= completionThreshold && hasMoved) {
                completeSwipeVerification();
            }
        }
    });
    
    document.addEventListener('touchend', () => {
        if (isDragging) {
            isDragging = false;
            hasMoved = false;
            handle.style.transition = 'left 0.3s ease';
            
            // If not completed, snap back
            if (!swipeVerified) {
                handle.style.left = '4px';
            }
        }
    });
    
    // Prevent accidental clicks from completing
    handle.addEventListener('click', (e) => {
        if (!swipeVerified) {
            e.preventDefault();
            e.stopPropagation();
        }
    });
}

// Complete swipe verification
function completeSwipeVerification() {
    if (swipeVerified) return;
    
    swipeVerified = true;
    const handle = document.getElementById('swipeHandle');
    const track = document.querySelector('.swipe-track');
    const confirmBtn = document.getElementById('confirmBookingBtn');
    
    if (handle && track) {
        const trackWidth = track.offsetWidth;
        const handleWidth = handle.offsetWidth;
        handle.style.left = (trackWidth - handleWidth - 4) + 'px';
        handle.style.transition = 'left 0.3s ease';
        handle.innerHTML = '<i class="fas fa-check"></i>';
    }
    
    if (confirmBtn) {
        confirmBtn.disabled = false;
        confirmBtn.classList.remove('btn-disabled');
    }
    
    console.log('✅ Swipe verification completed');
}

// ========================================
// TIME VISUALIZATION (Background Color Only)
// ========================================

let currentServerTime = null;
let currentServerDate = null;

// Helper function to get past slot pattern overlay gradient
function getPastSlotPatternOverlay() {
    return `
        repeating-linear-gradient(
            45deg,
            transparent,
            transparent 8px,
            rgba(107, 114, 128, 0.2) 8px,
            rgba(107, 114, 128, 0.2) 10px
        )`;
}

// Helper function to set past slot text color to grey
function setPastSlotTextColor(slot) {
    const timeText = slot.querySelector('div:first-child');
    const bookedText = slot.querySelector('div:last-child');
    if (timeText) {
        timeText.style.color = '#6b7280'; // Medium grey
    }
    if (bookedText) {
        bookedText.style.color = '#6b7280'; // Medium grey
    }
}

// Helper function to apply past slot styling
function applyPastSlotStyling(slot, isBooked) {
    slot.classList.add('time-past');
    const baseGradient = isBooked 
        ? 'linear-gradient(135deg, #fee2e2 0%, #fca5a5 100%)'
        : 'linear-gradient(135deg, #e0f7ff 0%, #bae6fd 100%)';
    slot.style.background = `${getPastSlotPatternOverlay()},\n${baseGradient}`;
    slot.style.backgroundBlendMode = 'normal';
    setPastSlotTextColor(slot);
}

// Helper function to re-check past slot status after booking changes
async function recheckPastSlotIfNeeded(slotDate, slotTime) {
    // Get currently selected date to match slots
    const selectedDate = getSelectedDate();
    const selectedDateISO = convertDateToISOFormat(selectedDate);
    
    // Only check if the booking date matches the currently selected date
    if (slotDate !== selectedDateISO) {
        return;
    }
    
    // Find the slot element
    const slotElement = document.querySelector(`[data-time="${slotTime}"]`);
    if (!slotElement) {
        return;
    }
    
    // Parse slot time
    const [hours, minutes] = slotTime.split(':').map(Number);
    const slotTimeMinutes = hours * 60 + minutes;
    const slotEndTime = slotTimeMinutes + 15; // 15-minute slots
    
    // Only re-check if slot is past and admin mode is enabled
    if (currentServerTime >= slotEndTime && adminMode) {
        // Reset the check flag to force re-check
        slotElement.dataset.pastSlotChecked = 'false';
        // Re-check the slot
        await checkAndUpdatePastSlot(slotElement, selectedDateISO);
    }
}

async function checkAndUpdatePastSlot(slot, selectedDateISO) {
    // Skip if already checked
    if (slot.dataset.pastSlotChecked === 'true') {
        return;
    }
    
    const timeStr = slot.dataset.time;
    if (!timeStr) return;
    
    try {
        const response = await fetch(`/api/check-past-slot?date=${selectedDateISO}&time=${timeStr}`);
        const data = await response.json();
        
        if (!data.success) {
            return;
        }
        
        // Mark as checked
        slot.dataset.pastSlotChecked = 'true';
        
        // Handle "Completed" status - show "Booked" text
        if (data.has_completed) {
            // Update slot to show "Booked" if it's not already booked
            if (!slot.classList.contains('booked')) {
                slot.classList.remove('available');
                slot.classList.add('booked');
                slot.innerHTML = `
                    <div style="font-size: 0.9rem; font-weight: 600; color: #6b7280;">
                        ${timeStr}
                    </div>
                    <div style="color: #6b7280; margin-top: 2px; font-weight: bold;">
                        Booked
                    </div>
                `;
            } else {
                // Update existing text to grey for past slots
                setPastSlotTextColor(slot);
            }
            
            // Apply past slot styling
            applyPastSlotStyling(slot, true);
        }
        
        // Handle dot indicator (only in admin mode)
        if (adminMode && data.needs_dot) {
            // Remove existing indicator if any
            const existingIndicator = slot.querySelector('.completed-indicator');
            if (!existingIndicator) {
                const indicator = document.createElement('div');
                indicator.className = 'completed-indicator';
                slot.appendChild(indicator);
            }
        } else {
            // Remove indicator if it exists
            const existingIndicator = slot.querySelector('.completed-indicator');
            if (existingIndicator) {
                existingIndicator.remove();
            }
        }
    } catch (error) {
        console.error('❌ Error checking past slot:', error);
    }
}

// Start time visualization
// Shared function to update a single slot's time-based visualization
function updateSlotTimeVisualization(slot, currentServerTime) {
    const timeStr = slot.dataset.time;
    if (!timeStr) return;
    
    // Parse slot time
    const [hours, minutes] = timeStr.split(':').map(Number);
    const slotTime = hours * 60 + minutes;
    const slotEndTime = slotTime + 15; // 15-minute slots
    
    // Determine if slot is booked
    const isBooked = slot.classList.contains('booked');
    
    // Only change background color, NOT innerHTML or any other properties
    if (currentServerTime >= slotEndTime) {
        // Past slot - add time-past class for CSS styling, remove time-current if present
        slot.classList.add('time-past');
        slot.classList.remove('time-current');
        
        // Check CSV for "Completed" status and dot indicator for past slots
        // This works for any date (today or past dates)
        const selectedDate = getSelectedDate();
        const selectedDateISO = convertDateToISOFormat(selectedDate);
        // Check CSV asynchronously (don't await to avoid blocking)
        checkAndUpdatePastSlot(slot, selectedDateISO);
        // Past slot - use same colors as future slots with pattern overlay
        // Option 3: Pattern Overlay - diagonal black stripes
        applyPastSlotStyling(slot, isBooked);
    } else if (currentServerTime >= slotTime && currentServerTime < slotEndTime) {
        // Current slot - remove time-past class if present, add time-current class
        slot.classList.remove('time-past');
        slot.classList.add('time-current');
        // Restore "Booked" text color to red for current/future booked slots
        if (isBooked) {
            const bookedText = slot.querySelector('div:last-child');
            if (bookedText) {
                bookedText.style.color = '#dc2626'; // Red
            }
        }
        // Current slot - gradient based on progress with pattern overlay on past portion
        const progress = (currentServerTime - slotTime) / 15;
        const progressPercent = progress * 100;
        
        // Set dark overlay to only cover past portion (left side)
        slot.style.setProperty('--progress-percent', `${progressPercent}%`);
        
        if (isBooked) {
            // Booked slot: past portion matches past booked slot exactly (135deg gradient), future portion matches future slots exactly
            // Use approach that ensures both portions are IDENTICAL to their respective slot types:
            // 1. Pattern overlay (clipped to past portion only) - same as past slots
            // 2. Past base 135deg gradient (clipped to past portion only) - same as past slots
            // 3. Future gradient (only on future portion) - same as future slots
            const futurePortionPercent = 100 - progressPercent;
            slot.style.background = `
                ${getPastSlotPatternOverlay()},
                linear-gradient(135deg, #fee2e2 0%, #fca5a5 100%),
                linear-gradient(135deg, #fca5a5 0%, #f87171 100%)
            `;
            slot.style.backgroundBlendMode = 'normal, normal, normal';
            // Layer 1 (pattern): only past portion, Layer 2 (past base gradient): only past portion, Layer 3 (future gradient): only future portion
            slot.style.backgroundSize = `${progressPercent}% 100%, ${progressPercent}% 100%, ${futurePortionPercent}% 100%`;
            slot.style.backgroundPosition = 'left top, left top, right top';
            slot.style.backgroundRepeat = 'no-repeat, no-repeat, no-repeat';
        } else {
            // Available slot: past portion matches past free slot exactly (135deg gradient), future portion matches future slots exactly
            // Use approach that ensures both portions are IDENTICAL to their respective slot types:
            // 1. Pattern overlay (clipped to past portion only) - same as past slots
            // 2. Past base 135deg gradient (clipped to past portion only) - same as past slots
            // 3. Future gradient (only on future portion) - same as future slots
            const futurePortionPercent = 100 - progressPercent;
            slot.style.background = `
                ${getPastSlotPatternOverlay()},
                linear-gradient(135deg, #e0f7ff 0%, #bae6fd 100%),
                linear-gradient(135deg, #bae6fd 0%, #7dd3fc 100%)
            `;
            slot.style.backgroundBlendMode = 'normal, normal, normal';
            // Layer 1 (pattern): only past portion, Layer 2 (past base gradient): only past portion, Layer 3 (future gradient): only future portion
            slot.style.backgroundSize = `${progressPercent}% 100%, ${progressPercent}% 100%, ${futurePortionPercent}% 100%`;
            slot.style.backgroundPosition = 'left top, left top, right top';
            slot.style.backgroundRepeat = 'no-repeat, no-repeat, no-repeat';
        }
    } else {
        // Future slot - remove time-past and time-current classes if present
        slot.classList.remove('time-past');
        slot.classList.remove('time-current');
        // Remove pattern overlay blend mode and reset background properties
        slot.style.backgroundBlendMode = '';
        slot.style.backgroundSize = '';
        slot.style.backgroundPosition = '';
        slot.style.backgroundRepeat = '';
        // Future slot - normal background (darker colors)
        if (isBooked) {
            // Future booked slots: darker red gradient
            slot.style.background = 'linear-gradient(135deg, #fca5a5 0%, #f87171 100%)';
            // Ensure "Booked" text color is red for future booked slots
            const bookedText = slot.querySelector('div:last-child');
            if (bookedText) {
                bookedText.style.color = '#dc2626'; // Red
            }
        } else {
            // Future free slots: darker blue gradient
            slot.style.background = 'linear-gradient(135deg, #bae6fd 0%, #7dd3fc 100%)';
        }
    }
}

function startTimeVisualization() {
    // Update time visualization immediately
    updateTimeVisualization();
}

// Helper function to check if time visualization should be applied (only for today)
function shouldApplyTimeVisualization(serverDate) {
    const selectedDate = getSelectedDate();
    const selectedDateISO = convertDateToISOFormat(selectedDate);
    return selectedDateISO === serverDate;
}

// Helper function to update all slots' time visualization
function updateAllSlotsTimeVisualization() {
    const slots = document.querySelectorAll('.time-slot');
    slots.forEach(slot => {
        updateSlotTimeVisualization(slot, currentServerTime);
    });
}

function handleTimeUpdate(data) {
    // Handle WebSocket time_update event from server
    currentServerTime = data.total_minutes;
    currentServerDate = data.date_string;
    
    // Only show time visualization for today (server date)
    if (!shouldApplyTimeVisualization(currentServerDate)) {
        return; // Don't clear anything, just skip
    }
    
    // Update background colors for all slots
    updateAllSlotsTimeVisualization();
}

async function updateTimeVisualization() {
    try {
        const response = await fetch('/api/current_time');
        const data = await response.json();
        
        if (data.success) {
            currentServerTime = data.time.total_minutes;
            currentServerDate = data.time.date_string;
            
            const selectedDate = getSelectedDate();
            const selectedDateISO = convertDateToISOFormat(selectedDate);
            
            // If viewing a future date (not today), set all slots to future colors
            if (selectedDateISO !== currentServerDate) {
                const slots = document.querySelectorAll('.time-slot');
                slots.forEach(slot => {
                    // Skip "Next Day" slot
                    if (slot.classList.contains('next-day-slot')) {
                        return;
                    }
                    
                    // Remove time-current class when viewing non-today dates
                    slot.classList.remove('time-current');
                    
                    // If viewing a past date, all slots are past, so check CSV for all of them
                    if (selectedDateISO < currentServerDate) {
                        // For past dates, all slots are past, so check CSV for all of them
                        checkAndUpdatePastSlot(slot, selectedDateISO);
                    }
                    
                    // Remove time-past and time-current classes and reset background properties
                    slot.classList.remove('time-past');
                    slot.classList.remove('time-current');
                    slot.style.backgroundBlendMode = '';
                    slot.style.backgroundSize = '';
                    slot.style.backgroundPosition = '';
                    slot.style.backgroundRepeat = '';
                    
                    // Set all slots to future colors (darker) - will be overridden if CSV check marks as booked
                    const isBooked = slot.classList.contains('booked');
                    if (isBooked) {
                        slot.style.background = 'linear-gradient(135deg, #fca5a5 0%, #f87171 100%)';
                        const bookedText = slot.querySelector('div:last-child');
                        if (bookedText) {
                            bookedText.style.color = '#dc2626'; // Red
                        }
                    } else {
                        slot.style.background = 'linear-gradient(135deg, #bae6fd 0%, #7dd3fc 100%)';
                    }
                });
                return;
            }
            
            // For today, apply time-based visualization
            // Update background colors for all slots
            updateAllSlotsTimeVisualization();
        }
    } catch (error) {
        console.error('❌ Error updating time visualization:', error);
    }
}

// Update timeline visualization on resize
window.addEventListener('resize', function() {
    setTimeout(() => {
        updateTimeVisualization();
    }, 300);
});
