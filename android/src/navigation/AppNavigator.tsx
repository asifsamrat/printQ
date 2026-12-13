import React, { useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { BurgerMenuModal } from '../components/BurgerMenuModal';
import { colors, spacing } from '../theme/theme';
import { RootStackParamList } from './types';
import { HomeScreen } from '../screens/HomeScreen';
import { StationsScreen } from '../screens/StationsScreen';
import { MyJobsScreen } from '../screens/MyJobsScreen';
import { FilesScreen } from '../screens/FilesScreen';
import { AccountScreen } from '../screens/AccountScreen';
import { SettingsScreen } from '../screens/SettingsScreen';
import { CreateJobScreen } from '../screens/CreateJobScreen';

const Tab = createBottomTabNavigator<RootStackParamList>();
const Stack = createNativeStackNavigator<RootStackParamList>();

function MainTabs({ navigation }: { navigation: any }) {
  const [menuVisible, setMenuVisible] = useState(false);

  const handleMenuNavigate = (screen: string) => {
    if (
      screen === 'HomeTab' ||
      screen === 'StationsTab' ||
      screen === 'MyJobsTab' ||
      screen === 'FilesTab'
    ) {
      navigation.navigate('MainTabs', { screen });
    } else {
      navigation.navigate(screen);
    }
  };

  return (
    <>
      <Tab.Navigator
        screenOptions={({ route }) => ({
          tabBarHideOnKeyboard: true,
          tabBarActiveTintColor: colors.primary,
          tabBarInactiveTintColor: colors.textMuted,
          tabBarStyle: {
            backgroundColor: colors.surface,
            borderTopColor: colors.border,
          },
          headerStyle: {
            backgroundColor: colors.background,
            elevation: 0,
            shadowOpacity: 0,
            borderBottomWidth: 0,
          },
          headerShadowVisible: false,
          headerTitleStyle: {
            color: colors.text,
            fontWeight: '700',
          },
          headerRight: () => (
            <TouchableOpacity
              onPress={() => setMenuVisible(true)}
              accessibilityRole="button"
              accessibilityLabel="Open navigation menu"
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              style={{ paddingHorizontal: spacing.lg, paddingVertical: 6 }}
            >
              <Ionicons name="menu" size={24} color={colors.text} />
            </TouchableOpacity>
          ),
          tabBarIcon: ({ color, size, focused }) => {
            let iconName: keyof typeof Ionicons.glyphMap = 'home-outline';
            if (route.name === 'HomeTab') iconName = focused ? 'home' : 'home-outline';
            else if (route.name === 'StationsTab') iconName = focused ? 'print' : 'print-outline';
            else if (route.name === 'MyJobsTab') iconName = focused ? 'documents' : 'documents-outline';
            else if (route.name === 'FilesTab') iconName = focused ? 'folder' : 'folder-outline';
            return <Ionicons name={iconName} size={size} color={color} />;
          },
        })}
      >
        <Tab.Screen
          name="HomeTab"
          component={HomeScreen}
          options={{
            tabBarLabel: 'Home',
            headerTitle: () => (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View
                  style={{
                    width: 30,
                    height: 30,
                    borderRadius: 8,
                    backgroundColor: colors.primaryLight,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Ionicons name="print" size={18} color={colors.primary} />
                </View>
                <Text style={{ fontSize: 20, fontWeight: '800', color: colors.text }}>
                  Print<Text style={{ color: colors.primary }}>Q</Text>
                </Text>
              </View>
            ),
          }}
        />
        <Tab.Screen
          name="StationsTab"
          component={StationsScreen}
          options={{ title: 'Print', tabBarLabel: 'Print' }}
        />
        <Tab.Screen
          name="MyJobsTab"
          component={MyJobsScreen}
          options={{ title: 'My Jobs', tabBarLabel: 'My Jobs' }}
        />
        <Tab.Screen
          name="FilesTab"
          component={FilesScreen}
          options={{ title: '', tabBarLabel: 'Files' }}
        />
      </Tab.Navigator>

      <BurgerMenuModal
        visible={menuVisible}
        onClose={() => setMenuVisible(false)}
        onNavigate={handleMenuNavigate}
      />
    </>
  );
}

export function AppNavigator() {
  return (
    <Stack.Navigator
      screenOptions={{
        headerStyle: { backgroundColor: colors.background },
        headerShadowVisible: false,
        headerTintColor: colors.text,
        headerTitleStyle: { fontWeight: '700' },
      }}
    >
      <Stack.Screen
        name="MainTabs"
        component={MainTabs}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="CreateJob"
        component={CreateJobScreen}
        options={{ title: 'New Print Job' }}
      />
      <Stack.Screen
        name="Account"
        component={AccountScreen}
        options={{ title: 'Account' }}
      />
      <Stack.Screen
        name="Settings"
        component={SettingsScreen}
        options={{ title: 'Settings' }}
      />
    </Stack.Navigator>
  );
}
